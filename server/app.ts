// The HTTP API of shared/types.ts and the static files of the web app.

import { join } from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import helmet from 'helmet';
import type {
  ApiError,
  EvalSummary,
  Lang,
  Localized,
  Meta,
  Proposal,
  TicketDetails,
  TicketSummary,
} from '../shared/types.ts';
import type { ModelSource } from './agent/models/index.ts';
import type { Config } from './config.ts';
import type { Clock, Shop } from './contract.ts';
import type { Limits, Permission } from './limits.ts';
import { type Run, SANDBOX_LIFE_MS, type Sandbox, type Sandboxes } from './sandbox.ts';

export interface AppParts {
  config: Pick<Config, 'production' | 'trustProxy' | 'repoUrl'>;
  sandboxes: Sandboxes;
  models: ModelSource;
  limits: Limits;
  evals: EvalSummary[];
  createClock(): Clock;
  /** Serves the page: files of the build, or Vite during development. */
  web: RequestHandler;
  contentSecurityPolicy: boolean;
  onError(error: unknown): void;
}

const COOKIE = 'sandbox';
const HEARTBEAT_MS = 15_000;

export function createApp(parts: AppParts): express.Express {
  const { config, sandboxes, models, limits } = parts;
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders(parts.contentSecurityPolicy));

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST') refuseForeignRequest(req);
    next();
  });
  api.use(express.json({ limit: '10kb' }));

  // Does not open a sandbox: the page asks for /meta and /tickets at the same time and has to get one, not two.
  api.get('/meta', (req, res: Response<Meta>) => {
    const { source, name: model, recordedAt } = models;
    const sandbox = sandboxes.find(readCookie(req, COOKIE));
    const demoNow = (sandbox?.shop ?? parts.createClock()).now().toISOString();
    const activeRun = sandbox?.activeRun ?? null;
    const { evals } = parts;
    res.json({ source, model, recordedAt, demoNow, activeRun, evals, repoUrl: config.repoUrl });
  });

  const openSandbox = (req: Request, res: Response): Sandbox => {
    insistOn(limits.takeSandbox(req.ip ?? ''), 'too_many_sandboxes', res);
    return sandboxes.create();
  };
  const sandboxOf = (req: Request, res: Response): Sandbox => {
    const sandbox = sandboxes.find(readCookie(req, COOKIE)) ?? openSandbox(req, res);
    res.cookie(COOKIE, sandbox.id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.production,
      maxAge: SANDBOX_LIFE_MS,
    });
    return sandbox;
  };

  api.get('/tickets', (req, res: Response<TicketSummary[]>) => {
    res.json(sandboxOf(req, res).shop.listTickets());
  });

  api.get('/tickets/:id', (req, res: Response<TicketDetails>) => {
    const sandbox = sandboxOf(req, res);
    const ticket = sandbox.shop.ticket(req.params.id) ?? refuse(NOT_FOUND);
    const run = sandbox.lastRun(ticket.id);
    res.json({ ...ticket, run: run?.events.map((event) => sandbox.withCurrentProposal(event)) ?? null });
  });

  api.post('/tickets/:id/runs', (req, res: Response<{ runId: string }>) => {
    const sandbox = sandboxOf(req, res);
    const lang = readLang(req.body);
    const ticket = sandbox.shop.ticket(req.params.id) ?? refuse(NOT_FOUND);
    if (sandbox.activeRun) refuse(RUN_IS_ACTIVE);
    if (ticket.state === 'fixed') refuse(TICKET_IS_FIXED);
    const model = models.forTicket(ticket.id, lang) ?? refuse(noRecording(sandbox.shop, models));
    insistOn(limits.takeRun(sandbox.id, req.ip ?? ''), 'too_many_runs', res);
    const unfinished = sandbox.shop.replaceProposals(ticket.id);
    if (unfinished) refuse({ status: 409, code: 'refund_not_known', message: unfinished });
    res.status(201).json({ runId: sandbox.startRun(ticket.id, lang, model).id });
  });

  api.get('/runs/:id/events', (req, res) => {
    const sandbox = sandboxOf(req, res);
    streamRun(sandbox, sandbox.findRun(req.params.id) ?? refuse(NOT_FOUND), req, res);
  });

  api.post('/proposals/:id/confirm', async (req, res: Response<Proposal>) => {
    const { shop } = sandboxOf(req, res);
    const proposal = shop.proposal(req.params.id) ?? refuse(NOT_FOUND);
    const confirmed = await shop.confirm(proposal.id).catch((error: unknown) => {
      if (shop.closed) refuse(NOT_FOUND); // the visitor started over while DemoPay was asked
      throw error;
    });
    res.json(confirmed);
  });

  api.post('/proposals/:id/reject', (req, res: Response<Proposal>) => {
    const { shop } = sandboxOf(req, res);
    const proposal = shop.proposal(req.params.id) ?? refuse(NOT_FOUND);
    res.json(shop.reject(proposal.id));
  });

  api.post('/reset', (req, res: Response<{ ok: true }>) => {
    const sandbox = sandboxOf(req, res);
    insistOn(limits.takeSandbox(req.ip ?? ''), 'too_many_sandboxes', res);
    sandbox.reset();
    res.json({ ok: true });
  });

  api.use(() => refuse(NOT_FOUND));
  app.use('/api', api);
  app.use(parts.web);
  app.use(() => refuse(NOT_FOUND));
  app.use(answerWithError(parts.onError));
  return app;
}

/** Files of `npm run build`. Names in /assets contain a hash of the content, so they never change. */
export function builtWebApp(dir: string): RequestHandler {
  const router = express.Router();
  router.use('/assets', express.static(join(dir, 'assets'), { index: false, immutable: true, maxAge: '1y' }));
  router.use(express.static(dir, { setHeaders: (res) => void res.setHeader('Cache-Control', 'no-cache') }));
  return router;
}

/* ---------- a run as server-sent events ---------- */

function streamRun(sandbox: Sandbox, run: Run, req: Request, res: Response): void {
  let next = readLastEventId(req) + 1;
  if (run.finished && next >= run.events.length) {
    // The browser reconnects by itself after every end of a stream. 204 is the answer that stops it.
    res.status(204).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });

  const send = () => {
    for (const event of run.events.slice(next)) {
      res.write(`id: ${next++}\ndata: ${JSON.stringify(sandbox.withCurrentProposal(event))}\n\n`);
    }
    if (run.finished) res.end();
  };
  const unwatch = run.watch(send);
  const heartbeat = setInterval(() => res.write(': still here\n\n'), HEARTBEAT_MS);
  res.on('close', () => {
    unwatch();
    clearInterval(heartbeat);
  });
  res.flushHeaders();
  send();
}

function readLastEventId(req: Request): number {
  const id = req.get('last-event-id') ?? '';
  return /^\d{1,6}$/.test(id) ? Number(id) : -1;
}

/* ---------- requests ---------- */

function securityHeaders(contentSecurityPolicy: boolean): RequestHandler {
  return helmet({
    strictTransportSecurity: { includeSubDomains: false }, // the demo cannot speak for its neighbours
    contentSecurityPolicy: contentSecurityPolicy && {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
}

/** Another site can make a browser send a form, but not JSON, and it cannot hide where the request comes from. */
function refuseForeignRequest(req: Request): void {
  if (!isSameOrigin(req)) refuse(FOREIGN_ORIGIN);
  const type = req.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') refuse(NOT_JSON);
}

function isSameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  if (origin === undefined) return req.get('sec-fetch-site') === 'same-origin';
  return URL.canParse(origin) && new URL(origin).host === req.host;
}

function readCookie(req: Request, name: string): string | undefined {
  const pairs = (req.get('cookie') ?? '').split(';').map((pair) => pair.trim().split('='));
  return pairs.find(([key]) => key === name)?.[1];
}

function readLang(body: unknown): Lang {
  const lang = (body as { lang?: unknown } | undefined)?.lang;
  return lang === 'en' || lang === 'ru' ? lang : refuse(UNKNOWN_LANG);
}

/* ---------- errors ---------- */

interface Refusal {
  status: number;
  code: string;
  message: Localized;
}

class RefusedRequest extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) {
    super(refusal.message.en);
    this.refusal = refusal;
  }
}

function refuse(refusal: Refusal): never {
  throw new RefusedRequest(refusal);
}

function insistOn(permission: Permission, code: string, res: Response): void {
  if (permission.ok) return;
  res.set('Retry-After', String(permission.retryAfterSeconds));
  refuse({ status: 429, code, message: permission.message });
}

function answerWithError(onError: AppParts['onError']) {
  return (error: unknown, _req: Request, res: Response<ApiError>, next: NextFunction): void => {
    const refusal = error instanceof RefusedRequest ? error.refusal : refusalFor(error);
    if (refusal === INTERNAL) onError(error);
    if (res.headersSent) {
      next(error);
      return;
    }
    res.status(refusal.status).json({ error: { code: refusal.code, message: refusal.message } });
  };
}

/** Errors that Express and its body parser throw because of the request have a 4xx status. */
function refusalFor(error: unknown): Refusal {
  const status = error instanceof Error && 'status' in error ? error.status : 500;
  if (status === 413) return TOO_LARGE;
  return typeof status === 'number' && status >= 400 && status < 500 ? { ...BAD_REQUEST, status } : INTERNAL;
}

const NOT_FOUND: Refusal = {
  status: 404,
  code: 'not_found',
  message: { en: 'There is nothing here.', ru: 'Здесь ничего нет.' },
};
const RUN_IS_ACTIVE: Refusal = {
  status: 409,
  code: 'run_is_active',
  message: {
    en: 'Another investigation is still running. Wait until it ends.',
    ru: 'Другая проверка ещё идёт. Дождитесь, пока она закончится.',
  },
};
const TICKET_IS_FIXED: Refusal = {
  status: 409,
  code: 'ticket_is_fixed',
  message: {
    en: 'This ticket is already fixed. Press "Start over" to investigate it again.',
    ru: 'Это обращение уже решено. Чтобы разобрать его ещё раз, нажмите «Начать заново».',
  },
};
function noRecording(shop: Shop, models: ModelSource): Refusal {
  const recordedIn = (lang: Lang) =>
    shop
      .listTickets()
      .map(({ id }) => id)
      .filter((id) => models.forTicket(id, lang))
      .toSorted()
      .join(', ');
  const [en, ru] = [recordedIn('en'), recordedIn('ru')];
  return {
    status: 503,
    code: 'no_recording',
    message: {
      en: `The demo plays back what a model decided earlier, and this ticket has no recording in English yet. ${en ? `Recorded tickets: ${en}.` : 'There are no other recordings in English either.'}`,
      ru: `Демо воспроизводит записанные решения модели, а для этого обращения записи на русском пока нет. ${ru ? `Записаны обращения ${ru}.` : 'Других записей на русском тоже нет.'}`,
    },
  };
}
const FOREIGN_ORIGIN: Refusal = {
  status: 403,
  code: 'foreign_origin',
  message: { en: 'This request came from another site.', ru: 'Этот запрос пришёл с другого сайта.' },
};
const NOT_JSON: Refusal = {
  status: 415,
  code: 'not_json',
  message: { en: 'The request has to be JSON.', ru: 'Запрос должен быть в формате JSON.' },
};
const UNKNOWN_LANG: Refusal = {
  status: 400,
  code: 'unknown_lang',
  message: { en: 'The language has to be en or ru.', ru: 'Язык должен быть en или ru.' },
};
const TOO_LARGE: Refusal = {
  status: 413,
  code: 'too_large',
  message: { en: 'The request is too large.', ru: 'Запрос слишком большой.' },
};
const BAD_REQUEST: Refusal = {
  status: 400,
  code: 'bad_request',
  message: { en: 'The server does not understand this request.', ru: 'Сервер не понимает этот запрос.' },
};
const INTERNAL: Refusal = {
  status: 500,
  code: 'internal',
  message: {
    en: 'Something went wrong on our side. Please try again.',
    ru: 'Что-то сломалось на нашей стороне. Попробуйте ещё раз.',
  },
};
