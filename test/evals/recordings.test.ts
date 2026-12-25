import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { caseFor, LANGS } from '../../evals/args.ts';
import { CASES } from '../../evals/cases.ts';
import { investigateAndScore, RECORDINGS_DIR } from '../../evals/harness.ts';
import { createRecordedModel } from '../../server/agent/models/recorded.ts';
import type { Gateway } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';

const model = createRecordedModel({ dir: RECORDINGS_DIR });
const wanted = CASES.flatMap(({ ticketId }) => LANGS.map((lang) => ({ ticketId, lang })));
const isRecorded = ({ ticketId, lang }: (typeof wanted)[number]) => model.forTicket(ticketId, lang) !== null;
const recorded = wanted.filter(isRecorded);
const missing = wanted.filter((item) => !isRecorded(item)).map(({ ticketId, lang }) => `${ticketId}.${lang}`);

// One ticket is about a gateway that does not answer, and its timeouts are real.
describe('recordings', { timeout: 20_000 }, () => {
  let gateway: Gateway;
  beforeAll(async () => {
    gateway = await startGateway();
  });
  afterAll(() => gateway.close());

  // Not a failure: the page says that a ticket has no recording and names the others.
  if (missing.length > 0) it.todo(`exist for every ticket in both languages, missing: ${missing.join(', ')}`);

  // The tools and the checks run for real, so this fails when the data, a tool or a rule changes under a recording.
  it.each(recorded)('$ticketId in $lang replays to the expected verdict', async ({ ticketId, lang }) => {
    const run = await investigateAndScore({ gateway, model, expected: caseFor(ticketId), lang });
    expect(run.score.misses).toEqual([]);
  });
});
