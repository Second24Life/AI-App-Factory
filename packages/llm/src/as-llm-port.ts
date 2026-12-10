import type { LlmPort, LlmRequest, LlmResponse } from '@aaf/core';

import { modelForRole } from './config.js';
import type { LlmConfig, LlmProvider, LlmRole } from './types.js';

export interface AsLlmPortOptions {
  provider: LlmProvider;
  config: LlmConfig;
  /** Role used to pick the default model. Default: `codegen`. */
  role?: LlmRole;
  /** Fixed model override. */
  model?: string;
}

/**
 * Adapt `LlmProvider` to the core planner `LlmPort`.
 * Used when `--llm` is set so `planApp({ llm })` can refine entity fields.
 */
export function asLlmPort(options: AsLlmPortOptions): LlmPort {
  const role = options.role ?? 'codegen';
  const model = options.model ?? modelForRole(options.config, role);
  const name = `${options.provider.id}:${model}`;

  return {
    name,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const result = await options.provider.complete({
        ...(request.system !== undefined ? { system: request.system } : {}),
        messages: [{ role: 'user', content: request.prompt }],
        model,
        ...(request.maxTokens !== undefined ? { maxTokens: request.maxTokens } : {}),
        ...(request.responseFormat !== undefined ? { responseFormat: request.responseFormat } : {}),
        ...(request.signal !== undefined ? { signal: request.signal } : {}),
      });
      return { text: result.text };
    },
  };
}
