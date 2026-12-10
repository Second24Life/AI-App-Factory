import type { Diagnostic } from './types.js';

/**
 * TypeScript compiler diagnostics in classic and pretty forms:
 * - `file.ts(line,col): error TSxxxx: message`
 * - `file.ts:line:col - error TSxxxx: message`
 */
const TS_CLASSIC =
  /^(?<file>[^\s(]+)\((?<line>\d+),(?<col>\d+)\):\s+error\s+(?<code>TS\d+):\s+(?<message>.+)$/gm;
const TS_PRETTY =
  /^(?<file>[^\s:]+):(?<line>\d+):(?<col>\d+)\s+-\s+error\s+(?<code>TS\d+):\s+(?<message>.+)$/gm;

/** Parse TypeScript error diagnostics from combined compiler output. */
export function parseTypeScriptDiagnostics(...chunks: string[]): Diagnostic[] {
  const text = chunks.filter((chunk) => chunk.length > 0).join('\n');
  if (text === '') return [];

  const seen = new Set<string>();
  const out: Diagnostic[] = [];

  for (const pattern of [TS_CLASSIC, TS_PRETTY]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const groups = match.groups;
      if (groups === undefined) continue;
      const file = groups['file'] ?? '';
      const line = Number(groups['line']);
      const column = Number(groups['col']);
      const code = groups['code'] ?? '';
      const message = (groups['message'] ?? '').trim();
      if (file === '' || code === '' || message === '' || !Number.isFinite(line)) continue;
      const key = `${file}:${line}:${column}:${code}:${message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        file: file.replaceAll('\\', '/'),
        line,
        column: Number.isFinite(column) ? column : 1,
        code,
        message,
      });
    }
  }

  return out;
}

/** Human-readable `file:line:code:message` (column omitted for the compact form). */
export function formatDiagnostic(diagnostic: Diagnostic): string {
  return `${diagnostic.file}:${diagnostic.line}:${diagnostic.code}:${diagnostic.message}`;
}
