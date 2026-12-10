/**
 * Local stand-in for the end-to-end pipeline. The real orchestrator will live in
 * `packages/pipeline` (T007); the CLI only depends on this request/result shape.
 */

export const PIPELINE_STAGES = ['intake', 'plan', 'generate', 'validate', 'package'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface PipelineRequest {
  /** Natural-language app description. */
  prompt: string;
  /** Absolute output directory for the generated project. */
  outDir: string;
}

export interface PipelineResult {
  status: 'not_implemented';
  message: string;
  /** Stages that would run, in order; none are executed by the stub. */
  stages: PipelineStage[];
}

export type RunPipeline = (request: PipelineRequest) => Promise<PipelineResult>;

/** Accepts any request and reports that generation is not implemented yet. Writes nothing. */
export const runPipelineStub: RunPipeline = async () => ({
  status: 'not_implemented',
  message: 'Pipeline is not implemented yet; no files were generated.',
  stages: [...PIPELINE_STAGES],
});
