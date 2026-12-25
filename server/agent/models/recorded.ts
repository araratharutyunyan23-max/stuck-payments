// Plays back what a model decided earlier. Tools, checks and fixes are not in a recording, they run for real.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang, Recording } from '../../../shared/types.ts';
import { type Model, ModelError, type ModelSession } from '../../contract.ts';

export interface RecordedModel extends Model {
  /** The model that made the recording of this ticket and when, null if there is no recording. */
  forTicket(ticketId: string, lang: Lang): Model | null;
}

/** Reads recordings/<ticket>.<lang>.json once. A broken file stops the start of the server, not a visitor. */
export function createRecordedModel({ dir }: { dir: string }): RecordedModel {
  const recordings = readRecordings(dir);
  const newest = [...recordings.values()].toSorted((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];

  const forTicket = (ticketId: string, lang: Lang): Model | null => {
    const recording = recordings.get(keyOf(ticketId, lang));
    if (!recording) return null;
    const { model: name, recordedAt } = recording;
    return { source: 'recorded', name, recordedAt, open: () => replay(recording) };
  };

  return {
    source: 'recorded',
    name: newest?.model ?? 'no recordings',
    recordedAt: newest?.recordedAt ?? null,
    forTicket,
    open(task) {
      const model = forTicket(task.ticketId, task.lang);
      if (!model) throw new ModelError(`There is no recording for ${task.ticketId} in ${task.lang}`);
      return model.open(task);
    },
  };
}

function replay(recording: Recording): ModelSession {
  const turns = recording.turns.values();
  let calls = 0;
  return {
    async next() {
      const { value: turn } = turns.next();
      if (!turn) throw new ModelError('The recording is over, but the investigation is not');
      return {
        ms: turn.ms,
        calls: turn.calls.map(({ tool, input }) => ({ id: `call_${++calls}`, tool, input })),
      };
    },
  };
}

const keyOf = (ticketId: string, lang: Lang) => `${ticketId}.${lang}`;

function readRecordings(dir: string): Map<string, Recording> {
  const recordings = new Map<string, Recording>();
  for (const file of filesIn(dir)) {
    const recording = parse(file, readFileSync(join(dir, file), 'utf8'));
    recordings.set(keyOf(recording.ticketId, recording.lang), recording);
  }
  return recordings;
}

function filesIn(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

function parse(file: string, json: string): Recording {
  const recording = JSON.parse(json) as Recording;
  if (file !== `${keyOf(recording.ticketId, recording.lang)}.json` || !Array.isArray(recording.turns)) {
    throw new Error(`recordings/${file} is not a recording of the ticket in its name`);
  }
  return recording;
}
