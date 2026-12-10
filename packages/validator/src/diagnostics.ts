import type { Diagnostic } from './types.js';

/**
 * TypeScript compiler diagnostics in classic, pretty, and fileless forms:
 * - `file.ts(line,col): error TSxxxx: message`
 * - `file.ts:line:col - error TSxxxx: message`
 * - `error TSxxxx: message` (TS5xxx config / option errors without a path)
 */
const TS_CLASSIC =
  /^(?<file>[^\s(]+)\((?<line>\d+),(?<col>\d+)\):\s+error\s+(?<code>TS\d+):\s+(?<message>.+)$/gm;
const TS_PRETTY =
  /^(?<file>[^\s:]+):(?<line>\d+):(?<col>\d+)\s+-\s+error\s+(?<code>TS\d+):\s+(?<message>.+)$/gm;
const TS_FILELESS = /^(?:error\s+)?(?<code>TS\d+):\s+(?<message>.+)$/gm;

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
      pushDiagnostic(out, seen, {
        file: file.replaceAll('\\', '/'),
        line,
        column: Number.isFinite(column) ? column : 1,
        code,
        message,
      });
    }
  }

  // Fileless lines (avoid re-parsing lines that already matched with a path).
  TS_FILELESS.lastIndex = 0;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    // Skip lines that look like path-qualified diagnostics.
    if (/\.(ts|tsx|js|jsx)\(\d+,\d+\):/.test(trimmed)) continue;
    if (/\.(ts|tsx|js|jsx):\d+:\d+\s+-/.test(trimmed)) continue;
    TS_FILELESS.lastIndex = 0;
    const match = TS_FILELESS.exec(trimmed);
    if (match?.groups === undefined) continue;
    const code = match.groups['code'] ?? '';
    const message = (match.groups['message'] ?? '').trim();
    if (code === '' || message === '') continue;
    pushDiagnostic(out, seen, { file: '', line: 0, column: 0, code, message });
  }

  return out;
}

/** Human-readable `file:line:code:message` (or `code:message` when fileless). */
export function formatDiagnostic(diagnostic: Diagnostic): string {
  if (diagnostic.file === '') {
    return `${diagnostic.code}:${diagnostic.message}`;
  }
  return `${diagnostic.file}:${diagnostic.line}:${diagnostic.code}:${diagnostic.message}`;
}

function pushDiagnostic(out: Diagnostic[], seen: Set<string>, diagnostic: Diagnostic): void {
  const key = `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}:${diagnostic.code}:${diagnostic.message}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push(diagnostic);
}
