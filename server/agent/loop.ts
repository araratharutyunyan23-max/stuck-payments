// One investigation: ask the model what to do next, run the tools, check the verdict, report every step.

import { setTimeout as sleep } from 'node:timers/promises';
import type { Recording, RunEvent, RunFailedEvent, StepEvent, Verdict } from '../../shared/types.ts';
import {
  type InvestigateOptions,
  type Investigation,
  type ModelCall,
  ModelError,
  type Shop,
} from '../contract.ts';
import { changesData } from '../policy.ts';
import { checkVerdict, Readings } from './checks.ts';
import { FINISH_TOOL, parseVerdict } from './finish.ts';
import { SYSTEM_PROMPT, ticketMessage } from './prompt.ts';
import { TOOL_DEFINITIONS } from './tools.ts';

export const LIMITS = { turns: 10, toolCalls: 18, ms: 90_000, verdicts: 3 };

type Failure = Pick<RunFailedEvent, 'reason' | 'message'>;
type CallResult = { id: string; ok: boolean; content: string };
type Step = Omit<StepEvent, 'type' | 'n'>;

const TOOL_NAMES: ReadonlySet<string> = new Set(TOOL_DEFINITIONS.map((tool) => tool.name));
const FINISH_IS_NOT_ALONE =
  'finish has to be the only call of its turn. Read the other results first, then call finish alone.';

const FAILURES = {
  stepLimit: {
    reason: 'step_limit',
    message: {
      en: 'The agent used all its steps and did not reach a conclusion. Nothing has changed.',
      ru: 'Агент израсходовал все шаги и не пришёл к выводу. Ничего не изменилось.',
    },
  },
  timeout: {
    reason: 'timeout',
    message: {
      en: 'The investigation took longer than 90 seconds and was stopped. Nothing has changed.',
      ru: 'Проверка заняла больше 90 секунд и была остановлена. Ничего не изменилось.',
    },
  },
  cancelled: {
    reason: 'cancelled',
    message: {
      en: 'The investigation was cancelled. Nothing has changed.',
      ru: 'Проверка отменена. Ничего не изменилось.',
    },
  },
  modelError: {
    reason: 'model_error',
    message: {
      en: 'The model did not answer. Nothing has changed, you can try again.',
      ru: 'Модель не ответила. Ничего не изменилось, можно попробовать ещё раз.',
    },
  },
  modelRefused: {
    reason: 'model_refused',
    message: {
      en: 'The model declined to work on this ticket. A person has to look at it.',
      ru: 'Модель отказалась разбирать это обращение. Его должен посмотреть человек.',
    },
  },
  internal: {
    reason: 'internal_error',
    message: {
      en: 'Something went wrong on our side. Nothing has changed, you can try again.',
      ru: 'Что-то сломалось на нашей стороне. Ничего не изменилось, можно попробовать ещё раз.',
    },
  },
  checksFailed: {
    reason: 'checks_failed',
    message: {
      en: 'The verdict did not pass the checks, so it is not shown. A person has to look at the ticket.',
      ru: 'Вывод агента не прошёл проверки, поэтому он не показан. Обращение должен посмотреть человек.',
    },
  },
} satisfies Record<string, Failure>;

export async function investigate(options: InvestigateOptions): Promise<Investigation> {
  const deadline = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  const run = new Run(options, signal);
  const timer = setTimeout(() => deadline.abort(new Error('The time of the run is over')), LIMITS.ms);
  try {
    const failure = await run.play();
    if (failure) run.fail(failure);
  } catch (error) {
    if (options.signal?.aborted) run.fail(FAILURES.cancelled);
    else if (deadline.signal.aborted) run.fail(FAILURES.timeout);
    else {
      options.onError?.(error);
      run.fail(failureOf(error, run.verdictsRejected > 0));
    }
  } finally {
    clearTimeout(timer);
  }
  return { events: run.events, turns: run.turns };
}

function failureOf(error: unknown, verdictRejected: boolean): Failure {
  if (!(error instanceof ModelError)) return FAILURES.internal;
  if (error.refused) return FAILURES.modelRefused;
  // The last word of the model was a verdict that did not pass, and it has nothing better to say.
  return verdictRejected ? FAILURES.checksFailed : FAILURES.modelError;
}

class Run {
  readonly events: RunEvent[] = [];
  readonly turns: Recording['turns'] = [];
  verdictsRejected = 0;

  readonly #options: InvestigateOptions;
  readonly #signal: AbortSignal;
  readonly #ticket: NonNullable<ReturnType<Shop['ticket']>>;
  readonly #readings: Readings;
  #toolCalls = 0;
  #steps = 0;

  constructor(options: InvestigateOptions, signal: AbortSignal) {
    const ticket = options.shop.ticket(options.ticketId);
    if (!ticket) throw new Error(`There is no ticket ${options.ticketId}`);
    this.#options = options;
    this.#signal = signal;
    this.#ticket = ticket;
    this.#readings = new Readings(ticket.known.map((fact) => fact.ref));
  }

  /** Returns why the run failed, or null after a verdict. */
  async play(): Promise<Failure | null> {
    const { shop, model, ticketId, lang, runId, pace } = this.#options;
    const { source, name, recordedAt } = model;
    this.#emit({ type: 'started', runId, ticketId, lang, source, model: name, recordedAt });

    const session = model.open({
      ticketId,
      lang,
      system: SYSTEM_PROMPT,
      message: ticketMessage(this.#ticket, lang, shop.now()),
      tools: [...TOOL_DEFINITIONS, FINISH_TOOL],
    });
    let results: CallResult[] = [];
    let reminded = false;

    for (let turn = 1; turn <= LIMITS.turns; turn++) {
      const { calls, ms } = await abortable(session.next(results, this.#signal), this.#signal);
      this.turns.push({ ms, calls: calls.map(({ tool, input }) => ({ tool, input })) });
      if (pace) await sleep(shortened(ms), undefined, { signal: this.#signal });

      if (calls.length === 0) {
        if (reminded) throw new ModelError('The model answered twice without a tool call');
        reminded = true;
        results = [];
        continue;
      }

      const [first] = calls;
      if (calls.length === 1 && first?.tool === 'finish') {
        const feedback = this.#finish(first);
        if (feedback === null) return null;
        this.verdictsRejected++;
        if (this.verdictsRejected === LIMITS.verdicts) return FAILURES.checksFailed;
        results = [{ id: first.id, ok: false, content: feedback }];
        continue;
      }

      this.#toolCalls += calls.filter((call) => call.tool !== 'finish').length;
      if (this.#toolCalls > LIMITS.toolCalls) return FAILURES.stepLimit;
      results = await this.#runTools(calls);
    }
    return FAILURES.stepLimit;
  }

  fail({ reason, message }: Failure): void {
    this.#emit({ type: 'failed', reason, message });
  }

  /** Returns what to tell the model, or null when the verdict was accepted and shown. */
  #finish(call: ModelCall): string | null {
    const parsed = parseVerdict(call.input);
    if (!parsed.ok) return `The verdict has a wrong shape: ${parsed.problems.join('; ')}.`;

    const checks = checkVerdict(parsed.verdict, this.#readings, this.#options.shop, this.#ticket);
    for (const check of checks) this.#emit(check);
    const failed = checks.filter((check) => !check.ok);
    if (failed.length > 0) {
      const reasons = failed.map((check) => `${check.check}: ${check.detail.en}`).join('\n');
      return `The verdict was not accepted.\n${reasons}\nCorrect it, read more facts if you need them, and call finish again.`;
    }
    this.#show(parsed.verdict);
    return null;
  }

  #show(verdict: Verdict): void {
    const { shop, ticketId, runId } = this.#options;
    const proposal = changesData(verdict.fix.kind) ? shop.createProposal(ticketId, runId, verdict) : null;
    this.#emit({ type: 'verdict', verdict, proposal });
  }

  /** Calls run at the same time. Steps are shown in the order of the model, each one as early as possible. */
  async #runTools(calls: ModelCall[]): Promise<CallResult[]> {
    const running = calls.map((call) => this.#runTool(call));
    // If the run stops at one call, nobody waits for the rest any more, and their errors are not news.
    void Promise.allSettled(running);

    const results: CallResult[] = [];
    for (const outcome of running) {
      const { step, ...result } = await outcome;
      if (step) this.#emit({ type: 'step', n: ++this.#steps, ...step });
      results.push(result);
    }
    return results;
  }

  async #runTool({ id, tool, input }: ModelCall): Promise<CallResult & { step: Step | null }> {
    if (tool === 'finish') return { id, ok: false, content: FINISH_IS_NOT_ALONE, step: null };
    if (!TOOL_NAMES.has(tool)) {
      const content = `There is no tool "${tool}". The tools are: ${[...TOOL_NAMES].join(', ')}, finish.`;
      return { id, ok: false, content, step: null };
    }
    const startedAt = performance.now();
    const result = await abortable(
      this.#options.shop.runTool(this.#options.ticketId, tool, input),
      this.#signal,
    );
    const ms = Math.round(performance.now() - startedAt);
    this.#readings.add(tool, input, result);

    const { ok, data, summary, lines, facts } = result;
    return { id, ok, content: JSON.stringify(data), step: { tool, input, ok, ms, summary, lines, facts } };
  }

  #emit(event: RunEvent): void {
    this.events.push(event);
    this.#options.onEvent(event);
  }
}

/** Neither the shop nor every model listens to a signal, so the loop itself stops waiting. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

const PAUSE = { shorter: 6, min: 500, max: 1400 };

/** Reading speed for a recording: the rhythm of the model, but nobody waits ten seconds for a saved answer. */
function shortened(ms: number): number {
  return Math.min(Math.max(ms / PAUSE.shorter, PAUSE.min), PAUSE.max);
}
