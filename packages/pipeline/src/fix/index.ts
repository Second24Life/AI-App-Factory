export { runValidateFixLoop } from './loop.js';
export { applyPatch, assertAllowedRelativePath } from './apply-patch.js';
export {
  DETERMINISTIC_FIXER_ID,
  DeterministicFixer,
  createDeterministicFixer,
} from './deterministic-fixer.js';
export { formatFixLoopSummary, toFixLoopJson } from './report.js';
export { readProjectFiles } from './read-project-files.js';
export { validateAndFixTree } from './validate-tree.js';
export { DEFAULT_MAX_FIX_ITERATIONS } from './types.js';
export type {
  FilePatch,
  FixAttempt,
  FixFailure,
  Fixer,
  FixIterationRecord,
  FixLoopOptions,
  FixLoopReport,
  FixPatch,
  ProjectFiles,
} from './types.js';
export type { ValidateFixTreeOptions, ValidateFixTreeResult } from './validate-tree.js';
