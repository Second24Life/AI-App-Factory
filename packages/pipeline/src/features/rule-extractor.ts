import type { FeatureInput } from '@aaf/core';

import { ENTITY_RULES, FEATURE_RULES, type TemplateId } from './catalog.js';
import type { FeatureExtraction, FeatureExtractor } from './types.js';

/**
 * Deterministic, offline feature extractor. Never throws: unmatched prompts
 * yield the core-only fallback (`features: []`, `templateId: 'node-api'`).
 */
export class RulesFeatureExtractor implements FeatureExtractor {
  readonly kind = 'rules' as const;

  extract(prompt: string): FeatureExtraction {
    const text = prompt.trim();
    if (text === '') {
      return coreOnlyFallback();
    }

    try {
      return extractFromText(text);
    } catch {
      return coreOnlyFallback();
    }
  }
}

/** Placeholder LLM extractor: keeps the seam, stays offline, delegates to rules. */
export class LlmFeatureExtractor implements FeatureExtractor {
  readonly kind = 'llm' as const;
  private readonly fallback: FeatureExtractor;

  constructor(fallback: FeatureExtractor = new RulesFeatureExtractor()) {
    this.fallback = fallback;
  }

  extract(prompt: string): FeatureExtraction {
    // Real model calls land later behind a flag; never block intake on network.
    return this.fallback.extract(prompt);
  }
}

function extractFromText(text: string): FeatureExtraction {
  const matchedFeatureIds = new Set<string>();
  const features: FeatureInput[] = [];
  const entities: string[] = [];

  for (const rule of FEATURE_RULES) {
    if (!rule.patterns.some((pattern) => pattern.test(text))) continue;
    matchedFeatureIds.add(rule.id);
    const feature: FeatureInput = {
      id: rule.id,
      title: rule.title,
      priority: 'must',
      ...(rule.description !== undefined ? { description: rule.description } : {}),
    };
    features.push(feature);
  }

  for (const rule of ENTITY_RULES) {
    if (!rule.patterns.some((pattern) => pattern.test(text))) continue;
    entities.push(rule.name);
    if (features.some((f) => featureIdOf(f) === rule.featureId)) continue;
    features.push({
      id: rule.featureId,
      title: rule.featureTitle,
      priority: 'must',
    });
  }

  const wantsUi = matchedFeatureIds.has('frontend-ui');
  const wantsApi = matchedFeatureIds.has('rest-api');
  // Ambiguous / feature-only prompts keep today's default: API on, UI off.
  const ui = wantsUi;
  const api = wantsApi || !wantsUi;

  const templateId: TemplateId = wantsUi ? 'vite-react' : 'node-api';

  return {
    templateId,
    features,
    entities,
    ui,
    api,
  };
}

function coreOnlyFallback(): FeatureExtraction {
  return {
    templateId: 'node-api',
    features: [],
    entities: [],
    ui: false,
    api: true,
  };
}

function featureIdOf(feature: FeatureInput): string | undefined {
  return typeof feature === 'string' ? undefined : feature.id;
}
