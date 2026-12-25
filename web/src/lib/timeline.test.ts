import { describe, expect, it } from 'vitest';
import { delivery, fact, record } from './fixtures.ts';
import { buildTimeline, type CallbackRow, mergeFacts, type TimelineRow } from './timeline.ts';

const callbacks = (rows: TimelineRow[]) => rows.filter((row): row is CallbackRow => row.type === 'callback');

describe('mergeFacts', () => {
  it('puts facts in time order', () => {
    const merged = mergeFacts(
      [fact('late', '14:00:00')],
      [fact('early', '13:00:00'), fact('middle', '13:30:00')],
    );
    expect(merged.map(({ ref }) => ref)).toEqual(['early', 'middle', 'late']);
  });

  it('keeps the old state of a record next to the new one, but no fact twice', () => {
    const state = (word: string, time: string) =>
      fact('payment:p_1', time, { title: { en: `p_1: ${word}`, ru: word } });
    const pending = state('pending', '13:00:00');
    const paid = state('paid', '15:00:00');
    expect(mergeFacts([pending], [paid, pending])).toEqual([pending, paid]);
  });
});

describe('buildTimeline', () => {
  it('is empty without facts', () => {
    expect(buildTimeline([])).toEqual([]);
  });

  it('says how long a pause was, and says nothing about a short one', () => {
    const rows = buildTimeline([fact('a', '13:00:00'), fact('b', '13:14:59'), fact('c', '15:24:59')]);
    expect(rows.map(({ type }) => type)).toEqual(['day', 'fact', 'fact', 'pause', 'fact']);
    expect(rows[3]).toMatchObject({ ms: 130 * 60_000 });
  });

  it('puts a callback before the records that it has changed in the same second', () => {
    const paid = fact('payment:p_1', '08:14:12', { tone: 'good' });
    const error = fact('log:1', '08:14:12', { kind: 'log' });
    const rows = buildTimeline([paid, error, delivery('delivery:1', '08:14:12', 200)]);
    expect(rows.map(({ type }) => type)).toEqual(['day', 'callback', 'fact', 'fact']);
  });

  it('starts a new day after the pause', () => {
    const rows = buildTimeline([fact('a', '2026-12-22T22:00:00Z'), fact('b', '2026-12-23T09:00:00Z')]);
    expect(rows.map(({ type }) => type)).toEqual(['day', 'fact', 'pause', 'day', 'fact']);
  });

  it('starts a new day at midnight even without a pause', () => {
    const rows = buildTimeline([fact('a', '2026-12-22T23:59:00Z'), fact('b', '2026-12-23T00:01:00Z')]);
    expect(rows.map(({ type }) => type)).toEqual(['day', 'fact', 'day', 'fact']);
  });
});

describe('callbacks', () => {
  it('joins a delivery with our record of the same callback', () => {
    const sent = delivery('delivery:1', '08:14:11', 200);
    const saved = record('callback:1', '08:14:12', 'callback_ok');
    const rows = callbacks(buildTimeline([saved, sent]));
    expect(rows).toEqual([
      { type: 'callback', at: sent.at, delivery: sent, record: saved, arrived: true, httpStatus: 200 },
    ]);
  });

  it('gives every delivery the nearest record and uses a record only once', () => {
    const first = delivery('delivery:1', '10:00:00', null);
    const second = delivery('delivery:2', '10:00:15', 200);
    const saved = record('callback:1', '10:00:01', 'callback_ok');
    const repeated = record('callback:2', '10:00:16', 'callback_duplicate');
    const rows = callbacks(buildTimeline([first, second, saved, repeated]));
    expect(rows.map((row) => [row.delivery?.ref, row.record?.ref])).toEqual([
      ['delivery:1', 'callback:1'],
      ['delivery:2', 'callback:2'],
    ]);
  });

  it('does not join callbacks of different payments or of different hours', () => {
    const sent = delivery('delivery:1', '10:00:00', 200);
    const other = { ...record('callback:1', '10:00:01', 'callback_ok'), paymentId: 'p_2' };
    const later = record('callback:2', '11:00:00', 'callback_ok');
    const rows = callbacks(buildTimeline([sent, other, later]));
    expect(rows.map((row) => [row.delivery?.ref, row.record?.ref])).toEqual([
      ['delivery:1', undefined],
      [undefined, 'callback:1'],
      [undefined, 'callback:2'],
    ]);
  });

  it('breaks the arrow when our server failed before saving anything', () => {
    const [row] = callbacks(buildTimeline([delivery('delivery:1', '13:04:01', 500)]));
    expect(row).toMatchObject({ arrived: false, httpStatus: 500, record: null });
  });

  it('breaks the arrow when our server refused the callback', () => {
    const rows = buildTimeline([
      delivery('delivery:1', '09:40:00', 401),
      record('callback:1', '09:40:00', 'callback_rejected'),
    ]);
    expect(callbacks(rows)).toMatchObject([{ arrived: false, httpStatus: 401 }]);
  });

  it('does not break it when the callback was saved and only our answer was late', () => {
    const rows = buildTimeline([
      delivery('delivery:1', '10:00:00', null),
      record('callback:1', '10:00:01', 'callback_ok'),
    ]);
    expect(callbacks(rows)).toMatchObject([{ arrived: true, httpStatus: null }]);
  });
});
