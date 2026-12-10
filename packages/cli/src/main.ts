import { runCli } from './run.js';

/** Process entry used by `bin/aaf.js`. */
export function main(argv: readonly string[]): Promise<number> {
  return runCli(argv);
}
