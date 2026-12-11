import { DEFAULT_MAX_FIX_ITERATIONS, DEFAULT_OUT_DIR } from './args.js';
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
      --force                Replace a previous aaf output dir (requires .aaf-output.json)
      --validate             Run validate→fix on a temp copy before packaging (deterministic
                             fixer unless --llm is set). Writes --out only if the loop ends green.
      --max-fix-iterations <n>
                             Max fix patches when --validate is set (default: ${DEFAULT_MAX_FIX_ITERATIONS})
      --llm <provider>       Enable LLM: fake | anthropic | openai-compatible
                             (default: off / rules-only; env AAF_LLM_PROVIDER)
      --llm-base-url <url>   Base URL for openai-compatible (must include /v1;
                             default Ollama http://localhost:11434/v1 — not doubled)
      --escalate             After fix iterations exhaust, one more attempt with the escalate model
      --env-file <path>      Opt-in load KEY=VALUE env file (or set AAF_LOAD_DOTENV=1).
                             Off by default — cwd .env is never auto-loaded.
      --json                 Print a machine-readable JSON summary to stdout
  -h, --help                 Show this help
  -v, --version              Show version

Notes:
  --force only replaces directories that contain .aaf-output.json from a prior aaf run.
  Unmarked dirs, dirs that contain .git, symlinks, and dangerous paths are refused.
  By default the pipeline validates the generated tree in a temp dir before packaging
  (broken output is not written). --validate replaces that check with a fix loop on the
  temp copy and packages the fixed tree only when green.
  Without --llm the factory stays fully offline (identical to previous releases).

LLM environment (optional, only with --llm):
  AAF_LLM_MAX_TOKENS         Response token limit for all roles (positive integer)
  AAF_LLM_MAX_TOKENS_INTAKE | _CODEGEN | _FIX
                             Per-role limit; wins over AAF_LLM_MAX_TOKENS
                             (defaults: intake 2048, fix 8192, otherwise provider 4096;
                             invalid or > 1000000 fall back to the defaults)
  AAF_LLM_REASONING_EFFORT   e.g. none | low | medium | high; sent as reasoning_effort by
                             openai-compatible only when set (none disables Ollama thinking)

Exit codes:
  0  pipeline completed with template-backed generation
  1  runtime / pipeline failure (prompt unreadable, stage error, validation failed)
  2  usage error (bad or missing arguments)
  3  stub fallback (unknown templateId, templates/ unresolved, or forceStub);
     see --json fields "generator" and "warnings" for the reason

Examples:
  ${CLI_NAME} "A todo list API with users and tags"
  ${CLI_NAME} --prompt "A habit tracker" --out .\\habit-tracker --json
  ${CLI_NAME} --prompt-file .\\idea.txt --force
  ${CLI_NAME} --prompt "A notes API" --out .\\notes --validate
  ${CLI_NAME} --prompt "блог: посты и комментарии" --llm anthropic --validate
  ${CLI_NAME} --prompt "todo API" --llm openai-compatible --llm-base-url http://localhost:11434/v1
`;
}
