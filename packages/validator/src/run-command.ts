import { spawn, spawnSync } from 'node:child_process';

const IS_WINDOWS = process.platform === 'win32';

/**
 * Env keys forwarded to validation child processes (canonical spellings).
 * Matching is **case-insensitive**; the child's env keeps the parent's original key casing
 * so Git Bash-style `COMSPEC` / `WINDIR` / `PROGRAMFILES` still pass through on Windows.
 */
export const CHILD_ENV_ALLOWLIST = [
  'PATH',
  'HOME',
  'USER',
  'USERNAME',
  'LOGNAME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'TEMP',
  'TMP',
  'TMPDIR',
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'OS',
  'TERM',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'CI',
] as const;

const ALLOWLIST_LOWER = new Set(CHILD_ENV_ALLOWLIST.map((key) => key.toLowerCase()));

export interface RunCommandOptions {
  cwd: string;
  timeoutMs: number;
  maxLogChars: number;
}

export interface RunCommandResult {
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  error?: string;
}

/**
 * Env for child processes: only an allowlisted subset of the parent env.
 * Intentionally drops `npm_*`, `INIT_CWD`, cloud credentials, and anything else
 * not required to run `npm` / `tsc` for the generated project.
 */
export function childEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (!ALLOWLIST_LOWER.has(key.toLowerCase())) continue;
    env[key] = value;
  }
  return env;
}

class TailBuffer {
  private text = '';
  private truncated = false;

  constructor(private readonly max: number) {}

  push(chunk: string): void {
    this.text += chunk;
    if (this.text.length > this.max) {
      this.text = this.text.slice(this.text.length - this.max);
      this.truncated = true;
    }
  }

  toString(): string {
    return this.truncated ? `[...truncated...]\n${this.text}` : this.text;
  }
}

function killTree(pid: number): void {
  try {
    if (IS_WINDOWS) {
      spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Process already gone.
  }
}

/**
 * Runs one allowlisted command. Never rejects: spawn errors and timeouts are reported
 * in the result. `argv` must come from the allowlist — on Windows it goes through the
 * shell (needed to launch `npm.cmd`), so it must never contain caller-provided text.
 */
export function runCommand(
  argv: readonly [string, ...string[]],
  options: RunCommandOptions,
): Promise<RunCommandResult> {
  const started = Date.now();
  const stdout = new TailBuffer(options.maxLogChars);
  const stderr = new TailBuffer(options.maxLogChars);
  return new Promise((resolve) => {
    let timedOut = false;
    let spawnError: string | undefined;
    let settled = false;

    // On Windows `npm` is `npm.cmd`, which needs a shell. The argv is allowlisted (no caller
    // text), so joining it into one command line is safe.
    const [command, args] = IS_WINDOWS ? [argv.join(' '), []] : [argv[0], argv.slice(1)];
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: childEnv(),
      shell: IS_WINDOWS,
      // A new process group on POSIX so a timeout can kill the whole tree.
      detached: !IS_WINDOWS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => stdout.push(chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => stderr.push(chunk));

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
    }, options.timeoutMs);

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let error = spawnError;
      if (timedOut) error = `Timed out after ${options.timeoutMs} ms`;
      else if (signal) error = `Killed by signal ${signal}`;
      resolve({
        exitCode,
        timedOut,
        durationMs: Date.now() - started,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
        ...(error === undefined ? {} : { error }),
      });
    };

    child.on('error', (err) => {
      spawnError = err.message;
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}
