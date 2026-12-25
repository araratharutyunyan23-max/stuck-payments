import type {
  ApiError,
  Lang,
  Localized,
  Meta,
  Proposal,
  RunEvent,
  TicketDetails,
  TicketSummary,
} from '../../../shared/types.ts';
import { isLastEvent } from './run.ts';

/** `not_recorded`: nothing is broken, the demo only has no recording for this ticket. */
export type ProblemKind = 'network' | 'expired' | 'server' | 'refused' | 'not_recorded';

/** What went wrong with a request. `message` is what the server said, if it said anything. */
export class Problem extends Error {
  readonly kind: ProblemKind;
  readonly text: Localized | null;

  constructor(kind: ProblemKind, text: Localized | null = null) {
    super(kind);
    this.kind = kind;
    this.text = text;
  }
}

export function toProblem(error: unknown): Problem {
  return error instanceof Problem ? error : new Problem('server');
}

export const api = {
  meta: () => request<Meta>('GET', '/api/meta'),
  tickets: () => request<TicketSummary[]>('GET', '/api/tickets'),
  ticket: (id: string) => request<TicketDetails>('GET', `/api/tickets/${encodeURIComponent(id)}`),
  startRun: (ticketId: string, lang: Lang) =>
    request<{ runId: string }>('POST', `/api/tickets/${encodeURIComponent(ticketId)}/runs`, { lang }),
  confirm: (proposalId: string) =>
    request<Proposal>('POST', `/api/proposals/${encodeURIComponent(proposalId)}/confirm`),
  reject: (proposalId: string) =>
    request<Proposal>('POST', `/api/proposals/${encodeURIComponent(proposalId)}/reject`),
  reset: () => request<{ ok: true }>('POST', '/api/reset'),
};

async function request<T>(method: 'GET' | 'POST', path: string, body: object = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(method === 'POST' && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new Problem('network');
  }
  if (!response.ok) throw await readProblem(response);
  return (await response.json()) as T;
}

async function readProblem(response: Response): Promise<Problem> {
  const { error }: Partial<ApiError> = await response.json().catch(() => ({}));
  const kind = error?.code === 'no_recording' ? 'not_recorded' : problemKind(response.status);
  return new Problem(kind, error?.message);
}

/** Ids come only from the server, so an unknown id means that the sandbox they belonged to is gone. */
export function problemKind(status: number): ProblemKind {
  if (status === 404 || status === 410) return 'expired';
  if (status >= 500) return 'server';
  return 'refused';
}

export interface RunStream {
  onEvent(index: number, event: RunEvent): void;
  onReconnecting(): void;
  /** The server refused to continue: the browser will not try again by itself. */
  onLost(): void;
}

/** Follows a run until its last event. The browser reconnects by itself and asks for the events it has missed. */
export function followRun(runId: string, stream: RunStream): () => void {
  const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  source.onmessage = (message: MessageEvent<string>) => {
    const event = JSON.parse(message.data) as RunEvent;
    if (isLastEvent(event)) source.close();
    stream.onEvent(Number(message.lastEventId), event);
  };
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) stream.onLost();
    else stream.onReconnecting();
  };
  return () => source.close();
}
