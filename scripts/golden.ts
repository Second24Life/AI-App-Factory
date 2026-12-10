#!/usr/bin/env node
/**
 * Golden intake (and optional generate+validate) comparison harness.
 *
 *   npm run golden -- --provider fake
 *   npm run golden -- --provider anthropic --model claude-haiku-5-5
 *   npm run golden -- --provider openai-compatible --model qwen2.5-coder:14b --loop
 *
 * Writes a JSON + markdown report under `.aaf-golden/` (gitignored).
 * Never prints API keys. CI should only run `--provider fake`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  createLlmProvider,
  loadLlmConfig,
  parseProviderId,
  type LlmProviderId,
  type LlmUsage,
} from '@aaf/llm';
import {
  createFeatureExtractor,
  intakeFromPrompt,
  runPipeline,
  type FeatureExtraction,
} from '@aaf/pipeline';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const casesPath = path.join(root, 'golden', 'cases.json');
const outDir = path.join(root, '.aaf-golden');

interface Expectation {
  templateId?: string;
  api?: boolean;
  ui?: boolean;
  entitiesIncludes?: string[];
  entitiesExcludes?: string[];
  featuresIncludes?: string[];
  featuresExcludes?: string[];
  relationsIncludes?: Array<{ from: string; to: string }>;
}

interface GoldenCase {
  id: string;
  lang: string;
  prompt: string;
  expect: Expectation;
}

interface CaseReport {
  id: string;
  lang: string;
  ok: boolean;
  latencyMs: number;
  usage: LlmUsage;
  failures: string[];
  extraction?: {
    templateId: string;
    entities: string[];
    features: string[];
    source: string;
    warnings: string[];
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      provider: { type: 'string', default: 'fake' },
      model: { type: 'string' },
      'base-url': { type: 'string' },
      loop: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(
      `Usage: npm run golden -- [--provider fake|anthropic|openai-compatible] [--model ID] [--base-url URL] [--loop]`,
    );
    process.exit(0);
  }

  let providerId: LlmProviderId;
  try {
    const parsed = parseProviderId(values.provider);
    if (parsed === undefined) throw new Error('provider required');
    providerId = parsed;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }

  const config = loadLlmConfig({
    provider: providerId,
    ...(values['base-url'] !== undefined ? { baseUrl: values['base-url'] } : {}),
  });
  if (config === undefined) {
    console.error('Failed to resolve LLM config');
    process.exit(2);
  }
  if (values.model !== undefined && values.model.trim() !== '') {
    config.models.intake = values.model.trim();
  }

  const provider = createLlmProvider({ config });
  const extractor = createFeatureExtractor({ mode: 'llm', provider, config });
  const cases = JSON.parse(await readFile(casesPath, 'utf8')) as GoldenCase[];

  const reports: CaseReport[] = [];
  let passed = 0;
  let totalInput = 0;
  let totalOutput = 0;
  let totalMs = 0;

  for (const item of cases) {
    const started = Date.now();
    const usage: LlmUsage = {};
    const failures: string[] = [];
    let extraction: FeatureExtraction | undefined;

    try {
      const intake = await intakeFromPrompt(item.prompt, { extractor });
      extraction = intake.extraction;
      failures.push(...assertExpectations(extraction, item.expect));

      if (values.loop) {
        const tmpOut = path.join(outDir, 'runs', item.id);
        const result = await runPipeline(
          { prompt: item.prompt, outDir: tmpOut },
          {
            featureExtractor: extractor,
            overwrite: true,
            validateAndFix: { maxIterations: 1 },
            validate: { steps: [] },
          },
        );
        if (result.status === 'failed') {
          failures.push(`pipeline: ${result.error?.message ?? result.message}`);
        }
      }
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }

    const latencyMs = Date.now() - started;
    totalMs += latencyMs;
    totalInput += usage.inputTokens ?? 0;
    totalOutput += usage.outputTokens ?? 0;
    const ok = failures.length === 0;
    if (ok) passed += 1;

    reports.push({
      id: item.id,
      lang: item.lang,
      ok,
      latencyMs,
      usage,
      failures,
      ...(extraction !== undefined
        ? {
            extraction: {
              templateId: extraction.templateId,
              entities: extraction.entities,
              features: extraction.features.map((f) =>
                typeof f === 'string' ? f : (f.id ?? f.title),
              ),
              source: extraction.source,
              warnings: extraction.warnings,
            },
          }
        : {}),
    });
  }

  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const summary = {
    provider: providerId,
    model: config.models.intake,
    total: cases.length,
    passed,
    passRate: cases.length === 0 ? 0 : passed / cases.length,
    totalLatencyMs: totalMs,
    avgLatencyMs: cases.length === 0 ? 0 : Math.round(totalMs / cases.length),
    tokens: { input: totalInput, output: totalOutput },
    /** Rough Anthropic Sonnet-class estimate; fake reports 0 cost. */
    costEstimateUsd: estimateCostUsd(providerId, totalInput, totalOutput),
    cases: reports,
  };

  const jsonPath = path.join(outDir, `report-${providerId}-${stamp}.json`);
  const mdPath = path.join(outDir, `report-${providerId}-${stamp}.md`);
  await writeFile(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  await writeFile(mdPath, formatMarkdown(summary), 'utf8');

  console.log(
    `golden: ${passed}/${cases.length} passed (${(summary.passRate * 100).toFixed(1)}%) provider=${providerId} model=${config.models.intake}`,
  );
  console.log(`report: ${jsonPath}`);
  process.exit(passed === cases.length ? 0 : 1);
}

function assertExpectations(extraction: FeatureExtraction, expect: Expectation): string[] {
  const failures: string[] = [];
  const featureIds = extraction.features.map((f) =>
    typeof f === 'string' ? f : (f.id ?? f.title),
  );

  if (expect.templateId !== undefined && extraction.templateId !== expect.templateId) {
    failures.push(`templateId: got ${extraction.templateId}, want ${expect.templateId}`);
  }
  if (expect.api !== undefined && extraction.api !== expect.api) {
    failures.push(`api: got ${extraction.api}, want ${expect.api}`);
  }
  if (expect.ui !== undefined && extraction.ui !== expect.ui) {
    failures.push(`ui: got ${extraction.ui}, want ${expect.ui}`);
  }
  for (const name of expect.entitiesIncludes ?? []) {
    if (!extraction.entities.includes(name)) failures.push(`missing entity ${name}`);
  }
  for (const name of expect.entitiesExcludes ?? []) {
    if (extraction.entities.includes(name)) failures.push(`unexpected entity ${name}`);
  }
  for (const id of expect.featuresIncludes ?? []) {
    if (!featureIds.includes(id)) failures.push(`missing feature ${id}`);
  }
  for (const id of expect.featuresExcludes ?? []) {
    if (featureIds.includes(id)) failures.push(`unexpected feature ${id}`);
  }
  for (const rel of expect.relationsIncludes ?? []) {
    const hit = extraction.relations.some((r) => r.child === rel.from && r.target === rel.to);
    if (!hit) failures.push(`missing relation ${rel.from}→${rel.to}`);
  }
  return failures;
}

function estimateCostUsd(provider: LlmProviderId, input: number, output: number): number {
  if (provider === 'fake' || provider === 'openai-compatible') return 0;
  // Ballpark Claude Sonnet-class: $3 / $15 per 1M tokens (order-of-magnitude only).
  return Number(((input / 1_000_000) * 3 + (output / 1_000_000) * 15).toFixed(6));
}

function formatMarkdown(summary: {
  provider: string;
  model: string;
  total: number;
  passed: number;
  passRate: number;
  avgLatencyMs: number;
  tokens: { input: number; output: number };
  costEstimateUsd: number;
  cases: CaseReport[];
}): string {
  const lines = [
    `# Golden report`,
    ``,
    `- Provider: \`${summary.provider}\``,
    `- Model: \`${summary.model}\``,
    `- Pass rate: **${summary.passed}/${summary.total}** (${(summary.passRate * 100).toFixed(1)}%)`,
    `- Avg latency: ${summary.avgLatencyMs} ms`,
    `- Tokens: in=${summary.tokens.input} out=${summary.tokens.output}`,
    `- Cost estimate: $${summary.costEstimateUsd}`,
    ``,
    `| Case | Lang | OK | Latency | Failures |`,
    `|---|---|---|---|---|`,
  ];
  for (const item of summary.cases) {
    lines.push(
      `| ${item.id} | ${item.lang} | ${item.ok ? 'pass' : 'fail'} | ${item.latencyMs}ms | ${item.failures.join('; ') || '—'} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
