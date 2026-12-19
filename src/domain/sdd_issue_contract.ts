import type { SddCatalogCapability } from './sdd_catalog_compatibility';
import type { SddPlan } from './pre_branch_sdd';
import { explicitSddObligations } from './sdd_incremental_plan';

export interface SddOwnerCandidate {
  readonly id: string;
  readonly path: string;
}

export type SddOwnerAssessment =
  | { readonly status: 'aligned' }
  | { readonly status: 'mismatch' | 'ambiguous'; readonly candidates: readonly SddOwnerCandidate[] };

const STOP = new Set(['about', 'after', 'against', 'and', 'before', 'branch', 'bug', 'case', 'cases', 'change',
  'check', 'checks', 'contract', 'from', 'issue', 'model', 'neutral', 'owner', 'request', 'review', 'sdd',
  'selects', 'the', 'with']);
const words = (value: string): Set<string> => new Set(value.toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/gu, '').split(/[^a-z0-9]+/u).filter(word => word.length >= 4 && !STOP.has(word)));

function candidate(capability: SddCatalogCapability): SddOwnerCandidate {
  return { id: capability.id, path: capability.specs[0] ?? '' };
}

/** A high-confidence title contradiction blocks publication; weak lexical evidence never chooses an owner. */
export function assessSddOwner(title: string, issueText: string, plan: SddPlan,
  capabilities: readonly SddCatalogCapability[], authorizedAnswers: readonly string[] = []): SddOwnerAssessment {
  const declarations = (text: string): Set<string> => new Set((text.match(
    /^[ \t]*(?:SDD owner|Owning SDD|Propietario SDD)[ \t]*:[ \t]*`?([a-z0-9][a-z0-9-]*|specs\/[a-z0-9-]+\.md)`?[ \t]*$/gimu) ?? [])
    .map(line => line.split(':').slice(1).join(':').trim().replace(/`/gu, '').toLowerCase()));
  const named = [...authorizedAnswers].reverse().map(declarations).find(answer => answer.size > 0)
    ?? declarations(issueText);
  if (named.size > 0) {
    const matches = capabilities.filter(capability => named.has(capability.id) || capability.specs.some(path => named.has(path)));
    const declaredPaths = [...named].filter(value => value.startsWith('specs/'));
    if (matches.length !== 1 || declaredPaths.length > 1 || [...named].some(value =>
      value !== matches[0].id && !matches[0].specs.includes(value))) {
      return { status: 'ambiguous', candidates: matches.slice(0, 4).map(candidate) };
    }
    const declaredPath = declaredPaths[0];
    return matches[0].id === plan.capabilityId && matches[0].specs.includes(plan.path)
      && (!declaredPath || plan.path === declaredPath)
      ? { status: 'aligned' }
      : { status: 'mismatch', candidates: [{ id: matches[0].id, path: declaredPath ?? candidate(matches[0]).path }] };
  }
  const titleWords = words(title);
  const scores = capabilities.map(capability => ({ capability,
    score: [...words(`${capability.id} ${capability.title}`)].filter(word => titleWords.has(word)).length }));
  const strongest = Math.max(0, ...scores.map(entry => entry.score));
  const selected = scores.find(entry => entry.capability.id === plan.capabilityId)?.score ?? 0;
  const candidates = scores.filter(entry => entry.score === strongest).slice(0, 4).map(entry => candidate(entry.capability));
  if (strongest >= 2 && candidates.length > 1) return { status: 'ambiguous', candidates };
  if (strongest < 2 || selected === strongest) return { status: 'aligned' };
  return { status: 'mismatch', candidates };
}

export type SddCaseMinimum = { readonly status: 'none' | 'ambiguous' }
  | { readonly status: 'minimum'; readonly value: number };

/** An explicit authorized answer resolves an ambiguous issue statement; historical counts are not requirements. */
export function assessSddCaseMinimum(issueText: string, authorizedAnswers: readonly string[]): SddCaseMinimum {
  const minimum = (input: string): SddCaseMinimum => {
    const active = input.split(/(?<=[.!?;])\s+|\r?\n+|\s+(?:but|pero|now|ahora)\s+/iu).filter(clause =>
      !/\b(?:historical|previously|previous|last run|old cases|hist[oó]ric[oa]s?|anterior(?:es)?)\b/iu.test(clause));
    const explicitlyNone = active.some(clause =>
      /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu.test(clause));
    const values = active.flatMap(sentence => [...sentence.matchAll(/(?:test budget|presupuesto de pruebas|numeric test budget|minimum|at least|al menos|m[ií]nimo(?: de)?)\s*(?:of|de)?\s*(?:at least|al menos)?\s*([1-9]\d{0,2})\s+(?:distinct\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:cases|tests|controls|casos|pruebas|controles)\b/giu)]
      .map(match => Number(match[1])));
    const unique = [...new Set(values)];
    return unique.length === 1 && !explicitlyNone ? { status: 'minimum', value: unique[0] }
      : { status: unique.length > 1 || (explicitlyNone && unique.length > 0) ? 'ambiguous' : 'none' };
  };
  const resolution = [...authorizedAnswers].reverse().map(answer => ({ result: minimum(answer), answer }))
    .find(({ result, answer }) => result.status !== 'none'
      || /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu.test(answer));
  return resolution?.result ?? minimum(issueText);
}

/** Count newly defined case identities; the immutable owner cannot redefine a retained case ID. */
export function countNewDistinctSddCases(markdown: string, reservedCaseIds: readonly string[]): number {
  const reserved = new Set(reservedCaseIds);
  return new Set(explicitSddObligations([markdown]).cases
    .filter(row => !reserved.has(row[0]))
    .map(row => row[0])).size;
}
