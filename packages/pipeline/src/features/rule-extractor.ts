import type { FeatureInput, StackConstraints } from '@aaf/core';

import {
  ENTITY_RULES,
  FEATURE_RULES,
  inferCatalogRelations,
  patternRe,
  patternRuCase,
  type CatalogPattern,
  type RuMorphCase,
  type TemplateId,
} from './catalog.js';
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
  const hasAuth = matchedCapabilityIds.has('auth');
  // Ambiguous / feature-only prompts keep today's default: API on, UI off.
  // UI prompts that also name domain entities still need an API surface.
  const ui = wantsUi;
  const api = wantsApi || !wantsUi || entities.length > 0;
  const templateId: TemplateId = wantsUi ? 'vite-react' : 'node-api';
  // Relations only for entities that matched (negated nouns never appear).
  const relations = inferCatalogRelations(entities, hasAuth);

  return {
    templateId,
    features,
    entities,
    relations,
    ui,
    api,
    constraints,
    source,
    warnings: [],
  };
}

/**
 * True when some pattern matches and the match is not negated (pre- or post-negation
 * within the same clause). Shared by all entity / capability rules.
 *
 * Coordinated lists:
 * - RU «без»/«нет»: after a comma (or «и»), only **genitive** catalog forms stay
 *   negated; **nominative** ends the scope.
 * - EN no/without: continue across and/or/nor; a **comma** ends the scope.
 */
export function matchesUnnegated(text: string, patterns: readonly CatalogPattern[]): boolean {
  for (const pattern of patterns) {
    const re = patternRe(pattern);
    const ruCase = patternRuCase(pattern);
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const global = new RegExp(re.source, flags);
    for (const match of text.matchAll(global)) {
      const index = match.index ?? 0;
      if (!isNegatedAt(text, index, match[0].length, ruCase)) return true;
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

/** Coordinating conjunctions that continue a negated list. */
const LIST_CONJUNCTIONS = new Set(['и', 'and', 'or', 'nor', 'или', 'либо']);

/**
 * Tokens that end a pre-negation span (purpose / contrast / infinitive), so
 * «без авторизации для учёта задач» and «без авторизации, только заметки»
 * still yield Task / Note.
 */
const SCOPE_STOPPERS = new Set(['для', 'to', 'только', 'лишь', 'only', 'just']);

/** Relative / subordinating words that start a new phrase after a negation cue. */
const SUBORDINATORS = new Set([
  'которые',
  'который',
  'которая',
  'которое',
  'которых',
  'that',
  'which',
  'who',
  'where',
  'when',
]);

function isNegatedAt(
  text: string,
  matchIndex: number,
  matchLength: number,
  ruCase: RuMorphCase,
): boolean {
  if (isPostNegated(text, matchIndex, matchLength)) return true;
  return isPreNegated(text, matchIndex, ruCase);
}

function isPreNegated(text: string, matchIndex: number, ruCase: RuMorphCase): boolean {
  const before = text.slice(0, matchIndex);
  const clause = before.slice(clauseStartIndex(before));
  const wordMatches = [...clause.matchAll(/[\p{L}\p{N}]+/gu)];
  if (wordMatches.length === 0) return false;

  for (let i = wordMatches.length - 1; i >= 0; i--) {
    const wordMatch = wordMatches[i]!;
    const cue = wordMatch[0]!.toLowerCase();
    // Whole-word cues only — «нижний» / «никто» are single tokens, not «ни».
    if (!/^(?:без|нет|ни|without|no|not)$/iu.test(cue)) continue;

    const cueEnd = (wordMatch.index ?? 0) + wordMatch[0]!.length;
    const betweenText = clause.slice(cueEnd);
    let betweenWords = (betweenText.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) =>
      word.toLowerCase(),
    );

    // «без возможности X»
    if (cue === 'без' && betweenWords[0] !== undefined && /^возможност/iu.test(betweenWords[0])) {
      betweenWords = betweenWords.slice(1);
    }

    // "no need for X"
    if (cue === 'no' && betweenWords[0] === 'need' && betweenWords[1] === 'for') {
      betweenWords = betweenWords.slice(2);
    }

    const isRu = cue === 'без' || cue === 'нет' || cue === 'ни';
    const isEn = cue === 'without' || cue === 'no' || cue === 'not';

    if (isEn) {
      // Comma starts a new EN list — negation does not cross it.
      if (/,/.test(betweenText)) continue;
      if (isNegationGap(betweenWords)) return true;
      continue;
    }

    if (isRu) {
      if (!isNegationGap(betweenWords)) continue;

      // No comma: first «без/нет/ни» object (+ «и»-joined genitives).
      if (!/,/.test(betweenText)) {
        // «без X и Y_nominative» — nominative after «и» leaves the span.
        if (betweenWords.some((word) => LIST_CONJUNCTIONS.has(word)) && ruCase === 'nominative') {
          continue;
        }
        return true;
      }

      // After a comma: genitive continues only as a direct list item
      // (right after «,» or «и»/«или» when the comma-segment starts with a list item).
      if (ruCase === 'genitive' && isDirectRuListContinuation(betweenText)) return true;
      continue;
    }
  }
  return false;
}

/**
 * After a comma under «без»/«нет»/«ни», the match continues the negated list only when
 * it sits directly after that comma (bridges only), or after «и»/«или» **and** the first
 * content word after the comma is itself a genitive catalog list item (not «список»/«много»).
 */
function isDirectRuListContinuation(betweenText: string): boolean {
  const lastComma = betweenText.lastIndexOf(',');
  const afterComma = lastComma === -1 ? betweenText : betweenText.slice(lastComma + 1);
  const words = (afterComma.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.toLowerCase());

  let start = 0;
  while (start < words.length && NEGATION_BRIDGES.has(words[start]!)) start++;
  const rest = words.slice(start);

  // «, комментариев» — nothing (or only bridges) between comma and match
  if (rest.length === 0) return true;

  const first = rest[0]!;
  // «, список постов и комментариев» — head noun is not a negated list item
  if (!isGenitiveCatalogWord(first)) return false;

  // «, комментариев и поиска» / «, комментариев, поиска и постов» (last comma segment)
  let lastConj = -1;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === 'и' || rest[i] === 'или' || rest[i] === 'либо') lastConj = i;
  }
  if (lastConj < 0) return false;

  const afterConj = rest.slice(lastConj + 1);
  return afterConj.every((word) => NEGATION_BRIDGES.has(word));
}

/** True when `word` matches a catalog pattern marked `ruCase: 'genitive'`. */
function isGenitiveCatalogWord(word: string): boolean {
  for (const rule of FEATURE_RULES) {
    for (const pattern of rule.patterns) {
      if (patternRuCase(pattern) !== 'genitive') continue;
      if (patternRe(pattern).test(word)) return true;
    }
  }
  for (const rule of ENTITY_RULES) {
    for (const pattern of rule.patterns) {
      if (patternRuCase(pattern) !== 'genitive') continue;
      if (patternRe(pattern).test(word)) return true;
    }
  }
  return false;
}

/**
 * Tokens between a negation cue and the match may be bridges, list conjunctions,
 * and other list-item / multi-word-head words — but not purpose stoppers or subordinators.
 */
function isNegationGap(between: string[]): boolean {
  if (between.length === 0) return true;
  if (between.every((word) => NEGATION_BRIDGES.has(word) || LIST_CONJUNCTIONS.has(word))) {
    return true;
  }
  for (const word of between) {
    if (SCOPE_STOPPERS.has(word) || SUBORDINATORS.has(word)) return false;
  }
  return true;
}

/** Post-negation in the same clause: «комментариев нет», «комментарии не нужны». */
function isPostNegated(text: string, matchIndex: number, matchLength: number): boolean {
  const after = text.slice(matchIndex + matchLength);
  const clause = after.slice(0, clauseEndLength(after));
  const words = clause.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return false;

  const first = words[0]!.toLowerCase();
  if (first === 'нет') return true;

  if (first === 'не' && words[1] !== undefined) {
    const second = words[1].toLowerCase();
    if (/^нужн/iu.test(second) || /^требу/iu.test(second)) return true;
  }

  // "… are not needed" / "… is not needed" / "… not needed"
  const joined = words.slice(0, 4).map((word) => word.toLowerCase());
  if (joined[0] === 'not' && joined[1] !== undefined && /^needed$/iu.test(joined[1])) return true;
  if (
    (joined[0] === 'are' || joined[0] === 'is') &&
    joined[1] === 'not' &&
    joined[2] !== undefined &&
    /^needed$/iu.test(joined[2])
  ) {
    return true;
  }

  return false;
}

/** Index after the last clause boundary in `before` (punctuation or stop word). */
function clauseStartIndex(before: string): number {
  let start = 0;
  // Soft commas are handled inside isPreNegated (RU case / EN list rules).
  // Hard stops: sentence end, contrast «но»/but, positive «с»/with.
  const boundary = /[.!?;]|[^\p{L}\p{N}](?:но|but|с|со|with)(?=[^\p{L}\p{N}]|$)/giu;
  for (const match of before.matchAll(boundary)) {
    start = (match.index ?? 0) + match[0].length;
  }
  return start;
}

/** How many characters of `after` stay in the current clause. */
function clauseEndLength(after: string): number {
  const boundary = /[.!?;]|[^\p{L}\p{N}](?:но|but|с|со|with)(?=[^\p{L}\p{N}]|$)/iu;
  const match = boundary.exec(after);
  return match ? match.index : after.length;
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
    relations: [],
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
