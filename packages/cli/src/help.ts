import { DEFAULT_OUT_DIR } from './args.js';
import { CLI_NAME, CLI_VERSION } from './version.js';

export function helpText(): string {
  return `${CLI_NAME} ${CLI_VERSION} — AI App Factory: turn an app description into a runnable project

Usage:
  ${CLI_NAME} [options] "<app description>"
  ${CLI_NAME} --prompt "<app description>" [options]
  ${CLI_NAME} --prompt-file <path> [options]

Options:
  -p, --prompt <text>        App description (alternative to the positional argument)
  -f, --prompt-file <path>   Read the app description from a UTF-8 text file
  -o, --out <dir>            Output directory for the generated project (default: ${DEFAULT_OUT_DIR})
      --json                 Print a machine-readable JSON summary to stdout
  -h, --help                 Show this help
  -v, --version              Show version

Exit codes:
  0  request accepted (pipeline is currently a stub; nothing is generated)
  1  runtime error (e.g. prompt file cannot be read, pipeline failure)
  2  usage error (bad or missing arguments)

Examples:
  ${CLI_NAME} "A todo list API with users and tags"
  ${CLI_NAME} --prompt "A habit tracker" --out .\\habit-tracker --json
  ${CLI_NAME} --prompt-file .\\idea.txt
`;
}
