import { describe, expect, it } from 'vitest';
import type { RunEvent } from '../../../shared/types.ts';
import { check, fact, failed, started, step, verdict } from './fixtures.ts';
import { isFinished, newRun, printReceipt, type Run, restoredRun, runReducer, VERDICT_PARTS } from './run.ts';

function receive(run: Run, ...events: RunEvent[]): Run {
  return events.reduce(
    (current, event) => runReducer(current, { type: 'received', index: current.events.length, event }),
    run,
  );
}

function print(run: Run, pieces: number): Run {
  return Array.from({ length: pieces }).reduce<Run>(
    (current) => runReducer(current, { type: 'printed' }),
    run,
  );
}

const slow = newRun('run_1', 'en', false);

describe('receiving events', () => {
  it('ignores events that a reconnected stream sends again', () => {
    const run = receive(slow, started, step(1, 2));
    expect(runReducer(run, { type: 'received', index: 0, event: started })).toBe(run);
  });

  it('knows that the connection works again when an event comes', () => {
    const broken = runReducer(slow, { type: 'connection', connection: 'reconnecting' });
    expect(receive(broken, started).connection).toBe('open');
  });

  it('is finished after a verdict or a failure', () => {
    expect(isFinished(receive(slow, started, step(1, 1)))).toBe(false);
    expect(isFinished(receive(slow, started, verdict))).toBe(true);
    expect(isFinished(receive(slow, started, failed))).toBe(true);
  });
});

describe('printing', () => {
  it('shows a step first and then its lines one by one', () => {
    const run = receive(slow, started, step(1, 2));
    const linesAfter = [1, 2, 3, 4].map((pieces) => {
      const [block] = printReceipt(print(run, pieces)).blocks;
      return block?.type === 'step' ? block.lines.length : null;
    });
    expect(linesAfter).toEqual([null, 0, 1, 2]);
  });

  it('puts the facts of a step on the timeline together with the step', () => {
    const run = receive(slow, started, step(1, 1), step(2, 1, [fact('gateway:p_1', '13:00:00')]));
    expect(printReceipt(print(run, 3)).facts).toHaveLength(0);
    expect(printReceipt(print(run, 4)).facts).toHaveLength(1);
  });

  it('never prints more than has arrived', () => {
    const run = print(receive(slow, started), 5);
    expect(run.printed).toBe(1);
    expect(printReceipt(receive(run, step(1, 1))).blocks).toHaveLength(0);
  });

  it('prints the verdict in parts and is complete after the last one', () => {
    const run = receive(slow, started, verdict);
    expect(printReceipt(print(run, 2)).parts).toEqual(['total']);
    expect(printReceipt(print(run, 5)).complete).toBe(false);
    const whole = printReceipt(print(run, 6));
    expect(whole.parts).toEqual(VERDICT_PARTS);
    expect(whole.complete).toBe(true);
  });

  it('shows everything at once after a skip, also what comes later', () => {
    const skipped = runReducer(receive(slow, started, step(1, 3)), { type: 'skipped' });
    expect(printReceipt(skipped)).toMatchObject({ queued: 0, onPaper: 5 });
    expect(printReceipt(receive(skipped, verdict)).complete).toBe(true);
  });

  it('shows a run from before a reload at once and in its own language', () => {
    const run = restoredRun([started, step(1, 1), verdict]);
    expect(run?.lang).toBe('ru');
    expect(run && printReceipt(run).complete).toBe(true);
    expect(restoredRun([])).toBeNull();
  });
});

describe('checks', () => {
  it('keeps the three checks of one answer together', () => {
    const run = receive(
      { ...slow, instant: true },
      started,
      check('evidence'),
      check('policy'),
      check('reply'),
    );
    expect(printReceipt(run).blocks).toHaveLength(1);
  });

  it('opens a new block when the agent answers again', () => {
    const run = receive(
      { ...slow, instant: true },
      started,
      ...[check('evidence'), check('policy', false), check('reply')],
      ...[check('evidence'), check('policy'), check('reply')],
    );
    const blocks = printReceipt(run).blocks.map((block) =>
      block.type === 'checks' ? block.checks.length : 0,
    );
    expect(blocks).toEqual([3, 3]);
  });
});
