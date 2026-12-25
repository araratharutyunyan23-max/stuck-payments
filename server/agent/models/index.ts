// Where the decisions of the model come from. The rest of the server does not know the difference.

import type { Lang } from '../../../shared/types.ts';
import type { Config } from '../../config.ts';
import type { Model } from '../../contract.ts';
import { createAnthropicModel } from './anthropic.ts';
import { createClaudeCliModel } from './claudeCli.ts';
import { createRecordedModel } from './recorded.ts';

export interface ModelSource extends Pick<Model, 'source' | 'name' | 'recordedAt'> {
  /** Null if there is no recording for this ticket. */
  forTicket(ticketId: string, lang: Lang): Model | null;
}

export function createModelSource(
  config: Pick<Config, 'agentSource' | 'agentModel' | 'agentEffort'>,
  recordingsDir: string,
): ModelSource {
  const options = { model: config.agentModel, effort: config.agentEffort };
  switch (config.agentSource) {
    case 'recorded':
      return createRecordedModel({ dir: recordingsDir });
    case 'anthropic':
      return live(createAnthropicModel(options));
    case 'claude-cli':
      return live(createClaudeCliModel(options));
  }
}

const live = (model: Model): ModelSource => ({ ...model, forTicket: () => model });
