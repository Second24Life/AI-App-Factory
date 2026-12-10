/** Patterns that may appear in error bodies / URLs when a key leaks. */
const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9]{16,}\b/g,
  /\bANTHROPIC_API_KEY\s*[=:]\s*\S+/gi,
  /\bOPENAI_API_KEY\s*[=:]\s*\S+/gi,
  /\bAAF_LLM_API_KEY\s*[=:]\s*\S+/gi,
  /\b(?:api[_-]?key|authorization|x-api-key)\s*[=:]\s*["']?[^\s"',}]+/gi,
  /\bBearer\s+[A-Za-z0-9._\-+=/]{8,}/gi,
];

const REDACTED = '[REDACTED]';

/** Replace API keys and auth headers in free-form text. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match) => {
      const lower = match.toLowerCase();
      if (lower.startsWith('bearer ')) return 'Bearer [REDACTED]';
      if (lower.includes('api') || lower.includes('authorization') || lower.includes('key')) {
        const sep = match.includes('=') ? '=' : match.includes(':') ? ':' : '';
        if (sep !== '') {
          const prefix = match.slice(0, match.indexOf(sep) + 1);
          return `${prefix}${REDACTED}`;
        }
      }
      return REDACTED;
    });
  }
  return out;
}

/** True when `text` still contains a plausible raw secret (for tests). */
export function containsLikelySecret(text: string): boolean {
  return (
    /sk-ant-[A-Za-z0-9_-]{12,}/.test(text) ||
    /sk-[A-Za-z0-9]{20,}/.test(text) ||
    /Bearer\s+[A-Za-z0-9._\-+=/]{16,}/.test(text)
  );
}
