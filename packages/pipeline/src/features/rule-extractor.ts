import type { FeatureInput, StackConstraints } from '@aaf/core';

import { ENTITY_RULES, FEATURE_RULES, type TemplateId } from './catalog.js';
import type { FeatureExtraction, FeatureExtractor } from './types.js';

/**
 * Deterministic, offline feature extractor. Never throws: unmatched prompts
 * yield the core-only fallback (`features: []`, `templateId: 'node-api'`).
 */
export class RulesFeatureExtractor implements FeatureExtractor {
  readonly kind = 'rules' as const;

  async extract(prompt: string): Promise<FeatureExtraction> {
    const text = prompt.trim();
    if (text === '') {
      return coreOnlyFallback('rules');
    }

    try {
      return extractFromText(text, 'rules');
    } catch {
      return coreOnlyFallback('rules');
    }
  }
}

/**
 * Placeholder LLM extractor: keeps the seam, stays offline, delegates to rules
 * and records a warning so callers can see the fallback.
 */
export class LlmFeatureExtractor implements FeatureExtractor {
  readonly kind = 'llm' as const;
  private readonly fallback: RulesFeatureExtractor;

  constructor(fallback: RulesFeatureExtractor = new RulesFeatureExtractor()) {
    this.fallback = fallback;
  }

  async extract(prompt: string): Promise<FeatureExtraction> {
    // Real model calls land later behind a flag; never block intake on network.
    const result = await this.fallback.extract(prompt);
    return {
      ...result,
      source: 'llm',
      warnings: [
        ...result.warnings,
        'LLM feature extractor is not configured; fell back to deterministic rules.',
      ],
    };
  }
}

function extractFromText(text: string, source: FeatureExtraction['source']): FeatureExtraction {
  const matchedCapabilityIds = new Set<string>();
  const features: FeatureInput[] = [];
  const entities: string[] = [];
  let constraints: StackConstraints = {};

  for (const rule of FEATURE_RULES) {
    if (!matchesUnnegated(text, rule.patterns)) continue;
    matchedCapabilityIds.add(rule.id);

    if (rule.effect === 'database') {
      constraints = { ...constraints, database: detectDatabase(text) };
      continue;
    }
    if (rule.effect === 'api-flag' || rule.effect === 'ui-flag') {
      continue;
    }

    // spec-feature
    const specId = rule.specId ?? rule.id;
    if (features.some((f) => featureIdOf(f) === specId)) continue;
    features.push({
      id: specId,
      title: rule.title,
      priority: 'must',
      ...(rule.description !== undefined ? { description: rule.description } : {}),
    });
  }

  for (const rule of ENTITY_RULES) {
    if (!matchesUnnegated(text, rule.patterns)) continue;
    entities.push(rule.name);
    if (features.some((f) => featureIdOf(f) === rule.featureId)) continue;
    features.push({
      id: rule.featureId,
      title: rule.featureTitle,
      priority: 'must',
    });
  }

  const wantsUi = matchedCapabilityIds.has('frontend-ui');
  const wantsApi = matchedCapabilityIds.has('rest-api');
  // Ambiguous / feature-only prompts keep today's default: API on, UI off.
  // UI prompts that also name domain entities still need an API surface.
  const ui = wantsUi;
  const api = wantsApi || !wantsUi || entities.length > 0;
  const templateId: TemplateId = wantsUi ? 'vite-react' : 'node-api';

  return {
    templateId,
    features,
    entities,
    ui,
    api,
    constraints,
    source,
    warnings: [],
  };
}

/**
 * True when some pattern matches and the match is not preceded by a simple
 * negation («без …», "no …", "without …", "not …") within a short same-clause window.
 */
export function matchesUnnegated(text: string, patterns: readonly RegExp[]): boolean {
  for (const pattern of patterns) {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const global = new RegExp(pattern.source, flags);
    for (const match of text.matchAll(global)) {
      const index = match.index ?? 0;
      if (!isNegatedAt(text, index)) return true;
    }
  }
  return false;
}

/** Modifiers allowed between a negation cue and the negated head («без всякой …», "no user …"). */
const NEGATION_BRIDGES = new Set([
  'any',
  'a',
  'an',
  'the',
  'all',
  'such',
  'user',
  'of',
  'всякой',
  'всякая',
  'всякое',
  'всякие',
  'всяких',
  'любой',
  'любая',
  'любое',
  'любые',
  'никакой',
  'никакая',
  'никакое',
  'никаких',
]);

/**
 * Look behind the match for «без» / without / no / not within the previous 1–3
 * tokens of the same clause. Only bridge modifiers may sit between the cue and
 * the match (so «без авторизации для учёта задач» still yields Task).
 * Clause boundaries: punctuation and `но` / `but` / `с` / `со` / `with`.
 */
function isNegatedAt(text: string, matchIndex: number): boolean {
  const before = text.slice(0, matchIndex);
  const clause = before.slice(clauseStartIndex(before));
  const words = clause.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return false;

  // Negation cue must fall inside the last 3 tokens; bridges fill the gap.
  const windowStart = Math.max(0, words.length - 3);
  for (let i = words.length - 1; i >= windowStart; i--) {
    if (!/^(?:без|without|no|not)$/iu.test(words[i]!)) continue;
    const between = words.slice(i + 1);
    if (between.every((word) => NEGATION_BRIDGES.has(word.toLowerCase()))) {
      return true;
    }
  }
  return false;
}

/** Index after the last clause boundary in `before` (punctuation or stop word). */
function clauseStartIndex(before: string): number {
  let start = 0;
  const boundary = /[.!?;,:]|[^\p{L}\p{N}](?:но|but|с|со|with)(?=[^\p{L}\p{N}]|$)/giu;
  for (const match of before.matchAll(boundary)) {
    start = (match.index ?? 0) + match[0].length;
  }
  return start;
}

function detectDatabase(text: string): string {
  if (/\bpostgres(?:ql)?\b/i.test(text) || /постгрес/i.test(text)) return 'PostgreSQL';
  if (/\bsqlite\b/i.test(text)) return 'SQLite';
  if (/\bmongo(?:db)?\b/i.test(text) || /монго/i.test(text)) return 'MongoDB';
  return 'memory';
}

function coreOnlyFallback(source: FeatureExtraction['source']): FeatureExtraction {
  return {
    templateId: 'node-api',
    features: [],
    entities: [],
    ui: false,
    api: true,
    constraints: {},
    source,
    warnings: [],
  };
}

function featureIdOf(feature: FeatureInput): string | undefined {
  return typeof feature === 'string' ? undefined : feature.id;
}
