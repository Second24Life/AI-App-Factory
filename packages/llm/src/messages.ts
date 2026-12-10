import type { LlmCompleteRequest, LlmMessage } from './types.js';

/** Normalize `system` + `messages` into a single message list. */
export function buildMessages(request: LlmCompleteRequest): LlmMessage[] {
  const out: LlmMessage[] = [];
  if (request.system !== undefined && request.system.trim() !== '') {
    out.push({ role: 'system', content: request.system });
  }
  for (const message of request.messages ?? []) {
    out.push({ role: message.role, content: message.content });
  }
  return out;
}

/** Stable fingerprint of the prompt for fake fixtures. */
export function promptFingerprint(request: LlmCompleteRequest): string {
  const parts = [
    request.system ?? '',
    ...(request.messages ?? []).map((m) => `${m.role}:${m.content}`),
    request.model ?? '',
    request.responseFormat ?? '',
    request.jsonSchema?.name ?? '',
  ];
  return simpleHash(parts.join('\n'));
}

function simpleHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
