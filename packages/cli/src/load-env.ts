import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Load a simple KEY=VALUE `.env` into `process.env` without overriding existing vars.
 * Missing file is a no-op. Never logs values.
 */
export function loadEnvFile(cwd: string, filename = '.env'): void {
  const filePath = path.resolve(cwd, filename);
  let text: string;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return;
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
