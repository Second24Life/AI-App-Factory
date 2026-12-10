import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface LoadEnvFileResult {
  loaded: boolean;
  applied: string[];
}

/**
 * Load a simple KEY=VALUE env file into `process.env` without overriding existing vars.
 * Missing file is a no-op. Never logs values.
 *
 * Security: cwd `.env` is **off by default**. An untrusted working directory must not be
 * able to set `AAF_LLM_BASE_URL` / `AAF_LLM_PROVIDER` and send prompts plus a real-env
 * API key to an arbitrary host. Opt in with `AAF_LOAD_DOTENV=1` or CLI `--env-file <path>`.
 * Real process.env and CLI flags always win over file values.
 */
export function loadEnvFile(cwd: string, filename = '.env'): LoadEnvFileResult {
  const filePath = path.isAbsolute(filename) ? filename : path.resolve(cwd, filename);
  let text: string;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return { loaded: false, applied: [] };
  }

  const applied: string[] = [];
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
    applied.push(key);
  }

  return { loaded: true, applied };
}

/** True when the operator opted into loading a dotenv file. */
export function shouldLoadDotEnv(
  env: NodeJS.ProcessEnv = process.env,
  cliEnvFile?: string,
): boolean {
  if (cliEnvFile !== undefined && cliEnvFile.trim() !== '') return true;
  return env.AAF_LOAD_DOTENV === '1' || env.AAF_LOAD_DOTENV === 'true';
}
