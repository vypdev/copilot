import { isSddCatalogOwnerPath, type SddCatalogCapability } from './sdd_catalog_compatibility';
import { SDD_MAX_OWNER_CANDIDATE_PATHS, SDD_MAX_OWNER_CANDIDATES, type SddPlan } from './pre_branch_sdd';
import { readSddCaseInventoryIds } from './sdd_draft_consistency';
import { canonicalSddNumericLiteral } from './sdd_numeric_literal';
import { SDD_MAX_EXPLICIT_CASE_MINIMUM } from './sdd_resource_budget';
import { readSddVisibleReferences, visibleSddContract } from './sdd_visible_references';

export interface SddOwnerCandidate {
  readonly id: string;
  readonly paths: readonly string[];
}

export type SddOwnerAssessment =
  | { readonly status: 'aligned' }
  | { readonly status: 'mismatch' | 'ambiguous'; readonly candidates: readonly SddOwnerCandidate[] };

const STOP = new Set(['about', 'after', 'against', 'and', 'before', 'bug', 'case', 'cases', 'change',
  'check', 'checks', 'contract', 'from', 'issue', 'model', 'neutral', 'owner', 'request', 'review', 'sdd',
  'selects', 'the', 'with']);
const words = (value: string): Set<string> => new Set(value.toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/gu, '').split(/[^a-z0-9]+/u).filter(word => word.length >= 4 && !STOP.has(word)));

/** Only visible prose can authorize a minimum or corroborate a catalog owner. */
const visibleIssueProse = (source: string): string => readSddVisibleReferences(visibleSddContract(source))
  .parts.filter(part => part.kind === 'text').map(part => part.value).join('');

function candidate(capability: SddCatalogCapability, preferredPath?: string): SddOwnerCandidate {
  return { id: capability.id, paths: preferredPath
    ? [preferredPath, ...capability.specs.filter(path => path !== preferredPath)].slice(0, SDD_MAX_OWNER_CANDIDATE_PATHS)
    : capability.specs.slice(0, SDD_MAX_OWNER_CANDIDATE_PATHS) };
}

function ownerDeclarations(markdown: string): Set<string> {
  const declarations = new Set<string>();
  for (const line of visibleSddContract(markdown).split('\n')) {
    const declaration = line.match(/^ {0,3}(?:SDD owner|Owning SDD|Propietario SDD)[ \t]*:[ \t]*`?([a-z0-9][a-z0-9-]*|specs\/[^\s`]+\.md)`?[ \t]*$/iu);
    if (declaration) declarations.add(/^specs\//iu.test(declaration[1])
      ? declaration[1] : declaration[1].toLowerCase());
  }
  return declarations;
}

/** An operational responsibility answer cannot amend the issue's catalog owner. */
export function isSddOwnerQuestion(text: string): boolean {
  const explicitSddOwner = /\b(?:SDD\s+(?:owner|ownership|path|(?:should|must|would|could|can|will)\s+own|owns?)|(?:owner|owning)\s+SDD|(?:ruta|propietari[oa])\s+del\s+SDD)\b/iu;
  const explicitCatalogOwner = /\b(?:catalog\s+(?:owner|ownership)|(?:owner|ownership)\s+(?:of|in)\s+the\s+catalog|propietari[oa]\s+del\s+cat[aá]logo)\b/iu;
  const verbFirstSddOwner = /\bowns?\s+(?:the|this|that)\s+SDD\b/iu;
  const catalogCapability = /\b(?:catalog\s+)?capabilit(?:y|ies)\b|\bcapacidad(?:es)?\s+del\s+cat[aá]logo\b/iu;
  const ownershipDecision = /\b(?:owner|owning|owns?|ownership|responsib(?:le|ility)|responsable|responsabilidad|propietari[oa]s?|pertenece|belongs?)\b/iu;
  const requestedBehavior = /\b(?:behaviou?r|functionality|feature|change|requirement|comportamiento|funcionalidad|cambio|requisito)\b/iu;
  const deicticTarget = /\b(?:this|that|it)\s*[?.!]*$/iu;
  return explicitSddOwner.test(text) || explicitCatalogOwner.test(text)
    || verbFirstSddOwner.test(text)
    || catalogCapability.test(text) && ownershipDecision.test(text)
      && (requestedBehavior.test(text) || deicticTarget.test(text));
}

/** A title is strong evidence; the issue's requested behavior resolves generic titles. */
function rankedOwners(title: string, issueText: string, capabilities: readonly SddCatalogCapability[]) {
  const titleWords = words(title);
  const behaviorWords = words(issueText.slice(0, 4000).replace(/^[ \t]*(?:SDD owner|Owning SDD|Propietario SDD)[^\n]*$/gimu, ''));
  return capabilities.map((capability, index) => {
    const ownerWords = words(`${capability.id} ${capability.title} ${capability.scope}`);
    const matches = [...ownerWords].filter(word => titleWords.has(word) || behaviorWords.has(word));
    const score = matches.reduce((value, word) => value + (titleWords.has(word) ? 2 : 0)
      + (behaviorWords.has(word) ? 1 : 0), 0);
    return { capability, score, support: matches.length, index };
  }).sort((left, right) => right.score - left.score || left.index - right.index);
}

/** A high-confidence title contradiction blocks publication; weak lexical evidence never chooses an owner. */
export function assessSddOwner(title: string, issueText: string, plan: SddPlan,
  capabilities: readonly SddCatalogCapability[], authorizedAnswers: readonly string[] = [],
  conflictingConcurrentAnswers = false): SddOwnerAssessment {
  const latestAnswer = authorizedAnswers.at(-1);
  const selectedAnswer = latestAnswer === undefined ? undefined : (() => {
    const answer = latestAnswer;
    const declarations = ownerDeclarations(answer);
    if (declarations.size > 0) return { named: declarations, direct: false };
    const literal = answer.trim().replace(/^`([^`]+)`$/u, '$1');
    const id = /^[a-z0-9][a-z0-9-]*$/iu.test(literal);
    if (id || isSddCatalogOwnerPath(literal)) {
      return { named: new Set([id ? literal.toLowerCase() : literal]), direct: true };
    }
    // These are replies to an owner question. Accept one explicit catalog identity in prose,
    // but do not infer a choice from a negated or unresolved answer.
    if (!/\b(?:(?:the\s+)?owner\s+(?:is|should\s+be|must\s+be)|(?:the\s+)?owning\s+sdd\s+(?:is|should\s+be|must\s+be)|(?:the\s+)?responsible\s+capability\s+(?:is|should\s+be|must\s+be)|(?:the\s+)?sdd\s+(?:owner\s+)?(?:is|should\s+be|must\s+be)|(?:use|choose|select|usar|elegir|seleccionar)\b|(?:el|la)\s+propietari[oa]\s+(?:es|debe\s+ser))\b/iu.test(answer)
      || /\b(?:not|no|never|cannot|can't|isn't|wasn't|instead of|rather than)\b/iu.test(answer)) return undefined;
    const mentions = new Set<string>();
    for (const capability of capabilities) {
      for (const value of [capability.id, ...capability.specs]) {
        const escaped = value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        const boundary = new RegExp(`(^|[^a-z0-9_./-])${escaped}(?=$|[^a-z0-9_./-]|\\.(?![a-z0-9]))`,
          value.startsWith('specs/') ? 'u' : 'iu');
        if (boundary.test(answer)) mentions.add(value);
      }
    }
    return mentions.size > 0 ? { named: mentions, direct: true } : undefined;
  })();
  const named = selectedAnswer?.named ?? ownerDeclarations(issueText);
  const ranked = rankedOwners(title, visibleIssueProse(issueText), capabilities);
  if (conflictingConcurrentAnswers) return { status: 'ambiguous',
    candidates: ranked.slice(0, SDD_MAX_OWNER_CANDIDATES).map(entry => candidate(entry.capability)) };
  if (latestAnswer !== undefined && !selectedAnswer) return { status: 'ambiguous',
    candidates: ranked.slice(0, SDD_MAX_OWNER_CANDIDATES).map(entry => candidate(entry.capability)) };
  if (named.size > 0) {
    if (plan.action === 'new' && !selectedAnswer?.direct && named.has(plan.capabilityId)
      && [...named].every(value => value === plan.capabilityId || value === plan.path)
      && !capabilities.some(capability => capability.id === plan.capabilityId
        || capability.specs.includes(plan.path))) return { status: 'aligned' };
    const matches = capabilities.filter(capability => named.has(capability.id) || capability.specs.some(path => named.has(path)));
    const declaredPaths = [...named].filter(value => value.startsWith('specs/'));
    if (matches.length !== 1 || declaredPaths.length > 1 || [...named].some(value =>
      !matches[0] || value !== matches[0].id && !matches[0].specs.includes(value))) {
      return { status: 'ambiguous', candidates: (matches.length ? matches : ranked.map(entry => entry.capability))
        .slice(0, SDD_MAX_OWNER_CANDIDATES).map(capability => candidate(capability)) };
    }
    const declaredPath = declaredPaths[0];
    const mismatch: SddOwnerAssessment = { status: 'mismatch',
      candidates: [candidate(matches[0], declaredPath)] };
    // A named registered SDD identifies a companion's owning capability. An
    // update, by contrast, must target the exact path when one was declared.
    if (plan.action === 'companion') return matches[0].id === plan.capabilityId
      ? { status: 'aligned' }
      : mismatch;
    return matches[0].id === plan.capabilityId
      && matches[0].specs.includes(plan.path)
      && (!declaredPath || plan.path === declaredPath)
      ? { status: 'aligned' }
      : mismatch;
  }
  const strongest = ranked[0]?.score ?? 0;
  const support = ranked[0]?.support ?? 0;
  const selected = ranked.find(entry => entry.capability.id === plan.capabilityId)?.score ?? 0;
  const credible = ranked.filter(entry => strongest - entry.score <= 1)
    .slice(0, SDD_MAX_OWNER_CANDIDATES).map(entry => candidate(entry.capability));
  if (support < 2 || credible.length > 1) return { status: 'ambiguous', candidates: credible };
  return selected === strongest ? { status: 'aligned' } : { status: 'mismatch', candidates: credible };
}

export type SddCaseMinimum = { readonly status: 'none' | 'ambiguous' }
  | { readonly status: 'minimum'; readonly value: number };

type ParsedSddCaseMinimum = SddCaseMinimum & {
  readonly outOfRangeExplicit?: boolean;
  readonly scopedCaseFloor?: boolean;
};

/** An explicit authorized answer resolves an ambiguous issue statement; historical counts are not requirements. */
export function assessSddCaseMinimum(issueText: string, authorizedAnswers: readonly string[], issueLocale = 'en-US'): SddCaseMinimum {
  const affirmativeOverride = (answer: string): boolean => {
    const claimed = /\b(?:supersedes?|replaces?|instead of|rather than|sustituye|reemplaza|corrige)\s+(?:(?:the|this|that|issue|prior|previous|earlier|old|original|current|el|la|este|esta|anterior|indicado|del|de)\s+){0,5}(?:minimum|budget|requirement|m[ií]nimo|presupuesto|requisito)\b/iu.test(answer);
    const denied = /\b(?:(?:do|does|did|will|would|should|can|could|must|may)\s+not|(?:don't|doesn't|didn't|won't|wouldn't|shouldn't|can't|couldn't|mustn't))\s+(?:\w+\s+){0,3}?(?:supersedes?|replaces?)\b|\bno\s+(?:\w+\s+){0,3}?(?:sustituye|reemplaza|corrige)\b|\bnot\s+(?:instead of|rather than)\b/iu.test(answer);
    return claimed && !denied;
  };
  const minimum = (input: string, allowHistoricalOverride = false): ParsedSddCaseMinimum => {
    // Keep source offsets stable for replacement clauses while accepting punctuation
    // between case modifiers. Only a second recognized modifier licenses the comma.
    const caseModifiers = (clause: string): string => clause.replace(
      /\b(distinct|unique|independent|different|new|strengthened),(\s+)(?=(?:distinct|unique|independent|different|new|strengthened)\b)/giu,
      (_, modifier: string, space: string) => `${modifier} ${space}`);
    const futureConditional = /\b(?:if|when|si|cuando)\b[^.!?;]*\b(?:later|in the future|subsequently|m[aá]s adelante|en el futuro|despu[eé]s)\b/iu;
    const clauses = input.split(/(?<=[.!?;])\s+|\r?\n+|,\s+(?:and|y)\s+(?!is\b|are\b|was\b|were\b|should\b|must\b|debe(?:n)?\b)|\s+and\s+(?!(?:this|that|it|the minimum|that minimum|these cases|those cases|the cases)\b)(?=(?:[a-z][\w-]*\s+){1,5}(?:is|are|should|must)(?:\s+not|n['’]t)\b)|\s+(?:but|pero|now|ahora)\s+/iu);
    const history = /\b(?:historical|previously|previous|earlier|prior|in the past|last run|old cases|old minimum|former minimum|hist[oó]ric[oa]s?|en el pasado|anterior(?:es)?)\b/iu;
    const stillCurrent = /\b(?:still appl(?:y|ies)|still required|remains? (?:in force|required)|continues? to apply|sigue vigente|a[uú]n (?:aplica|rige)|se mantiene)\b/iu;
    const historicalMinimum = /\b(?:minimum|m[ií]nimo|case\s+floor)\b/iu;
    const historicalCaseRequirement = /^\s*(?:(?:were|was|are|is|had been|son|eran|fueron)\s+)?(?:required|needed|mandatory|obligatory|requerid[oa]s?|necesari[oa]s?|obligatori[oa]s?|exigid[oa]s?)\b|^\s*(?:must|should|deben?|deber[ií]an?)\b/iu;
    const explicitlyAbsentHistoricalMinimum = /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu;
    const pastTenseRequirement = (clause: string): boolean =>
      /\b(?:were|was|had been|eran|fueron)\s+(?:required|needed|mandatory|obligatory|requerid[oa]s?|necesari[oa]s?|obligatori[oa]s?|exigid[oa]s?)\b/iu.test(clause)
      && /\b[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different|new|strengthened|test|de|prueba|nuevos?|nuevas?|distintos?|distintas?)\s+){0,5}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b/iu.test(caseModifiers(clause));
    const completedCaseObservation = (clause: string): boolean =>
      /\b[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different|new|strengthened|test|de|prueba|nuevos?|nuevas?|distintos?|distintas?)\s+){0,5}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\s+(?:(?:were|was|had been|have been|has been|have already been|has already been)\s+(?:tested|run|executed|completed|validated|checked|covered|observed|passed|added|created|implemented)|(?:passed|failed|ran|finished|completed)|(?:fueron|han sido)\s+(?:probad[oa]s?|ejecutad[oa]s?|validad[oa]s?|completad[oa]s?|observad[oa]s?))\b/iu.test(caseModifiers(clause));
    const pastVerbFirstCaseRequirement = /\b(?:needed|required)\s+[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different|new|strengthened|test)\s+){0,5}(?:cases?|tests?|controls?)\b/iu;
    const historicalClause = (clause: string): boolean => history.test(clause)
      || pastTenseRequirement(clause) || pastVerbFirstCaseRequirement.test(clause) || completedCaseObservation(clause);
    const activeIndices = clauses.flatMap((clause, index) => !futureConditional.test(clause)
      && (!historicalClause(clause) || stillCurrent.test(clause)
        || (allowHistoricalOverride && affirmativeOverride(clause))) ? [index] : []);
    const active = activeIndices.map(index => clauses[index]);
    // A recommendation supplies a proposed count, not the issue's binding floor.
    // A separate mandatory clause may still state an unambiguous minimum.
    const recommendationOnly = (clause: string): boolean =>
      /\b(?:recommend(?:ed|ation)?|suggest(?:ed|ion)?|advised|se\s+recomienda(?:n)?|recomendad[oa]s?|se\s+sugiere(?:n)?|sugerid[oa]s?)\b/iu.test(clause)
      && !/\b(?:required|mandatory|obligatory|must|shall|needs?|requires?|obligatori[oa]s?|requerid[oa]s?|exigid[oa]s?|debe(?:n)?)\b/iu.test(clause);
    const recommended = active.filter(recommendationOnly);
    const binding = active.filter(clause => !recommendationOnly(clause));
    const activeIndexSet = new Set(activeIndices);
    const explicitlyNone = active.some(clause =>
      /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu.test(clause));
    const pattern = /(?:test budget|presupuesto de pruebas|numeric test budget|minimum|at least|al menos|m[ií]nimo|no fewer than|no less than|not fewer than|not less than|no menos de|no menos que)\s*(?:(?:of|de)\s+)?(?:(?:is|es)\s+(?:(?:of|de)\s+)?)?(?:at least|al menos)?\s*([0-9][\d,._]*)\s+(?:(?:additional|extra)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls|casos(?:\s+de\s+pruebas?)?|pruebas|controles)\b/giu;
    const caseFloorPattern = /\bcase\s+floor\s+(?:(?:is|set)\s+)?(?:(?:at|of)\s+)?([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases)\b/giu;
    const numberFirstPattern = /\b([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls|casos(?:\s+de\s+pruebas?)?|pruebas|controles)\s*(?:nuev[oa]s?\s+)?(?:are|is|son|es)\s+(?:(?:the|el|la|un|una)\s+)?(?:minimum|m[ií]nimo)\b/giu;
    const numberFirstLowerBound = /\b([0-9][\d,._]*)\s+(?:or more|o m[aá]s)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls|casos(?:\s+de\s+pruebas?)?|pruebas|controles)\b/giu;
    const numberFirstPlus = /\b([0-9][\d,._]*)\s*\+\s*(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls|casos(?:\s+de\s+pruebas?)?|pruebas|controles)\b/giu;
    const numberFirstRequired = /\b([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls|casos(?:\s+de\s+pruebas?)?|pruebas|controles)\b(?=\s+(?:(?:are|is|were|was|son|eran|fueron)\s+)?(?:not\s+)?(?:required|needed|mandatory|obligatory|requerid[oa]s?|necesari[oa]s?|obligatori[oa]s?|exigid[oa]s?)\b)/giu;
    const numberFirstMandatoryAction = /\b([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls)\b(?=\s+(?:must|should|needs? to|has to|have to)\s+be\s+(?:included|added|covered|implemented)\b)/giu;
    const modalFirstRequired = /\b(?:must|shall|should|needs? to|has to|have to|(?:is|are) required to)\s+(?:include|add|provide|contain|cover|implement|have)\s+(?:at least\s+)?([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls)\b/giu;
    const modalCopularRequired = /\bthere\s+(?:must|shall|should)\s+be\s+(?:at least\s+)?([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls)\b/giu;
    const verbFirstRequired = /\b(?:need|needs|require|requires)\s+([0-9][\d,._]*)\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls)\b/giu;
    const spanishVerbFirstRequired = /\b(?:se\s+)?(?:requiere|requieren|necesita|necesitan|necesitamos|necesito|requerimos|requiero)\s+([0-9][\d,._]*)\s+(?:(?:nuevos?|nuevas?|distintos?|distintas?|de\s+prueba)\s+){0,3}(?:casos?|pruebas?|controles?)(?:\s+(?:nuevos?|nuevas?|distintos?|distintas?)){0,2}\b/giu;
    // Spelled-out floors are not parsed as numbers; they block until the maintainer supplies digits.
    const numberWord = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci[\p{L}]+|veinte|veinti[\p{L}]+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscientos|trescientos|cuatrocientos|quinientos|seiscientos|setecientos|ochocientos|novecientos|mil)`;
    const wordNumberFloor = new RegExp(String.raw`\b(?:minimum|m[ií]nimo|at least|al menos|no fewer than|no less than|no menos de|no menos que|need|needs|needed|require|requires|required|necesit(?:a|an|amos|o)|requier(?:e|en|o)|requerimos|there\s+(?:must|shall|should)\s+be|(?:must|shall|should|needs? to|has to|have to|(?:is|are) required to)\s+(?:not\s+)?(?:include|add|provide|contain|cover|implement|have)|debe(?:n|mos)?\s+(?:incluir|agregar|proporcionar|contener|cubrir|implementar))\s+(?:(?:is|es)\s+)?(?:(?:of|de|at least|al menos|a|an)\s+)?`
      + String.raw`${numberWord}(?:[-\s]+(?:(?:and|y)\s+)?${numberWord}){0,4}(?:\s+(?:or more|o m[aá]s))?`
      + String.raw`\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+)?(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b`, 'iu');
    const wordNumberFirstRequired = new RegExp(String.raw`\b${numberWord}(?:[-\s]+(?:(?:and|y)\s+)?${numberWord}){0,4}(?:\s+(?:or more|o m[aá]s))?`
      + String.raw`\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+)?(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\s+(?:(?:are|is|were|was|son|eran|fueron)\s+)?(?:required|needed|mandatory|obligatory|requerid[oa]s?|necesari[oa]s?|obligatori[oa]s?|exigid[oa]s?)\b`, 'iu');
    const deniedWrittenFloor = new RegExp(String.raw`\b(?:minimum|m[ií]nimo)\s+(?:(?:is|es)\s+)?(?:not|no)\s+${numberWord}\s+(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b`, 'iu');
    // Unknown case modifiers may need clarification, but an unrelated count must
    // stop at a clause connector or another quantity noun before reaching "cases".
    const unparsedCaseNounPhrase = String.raw`(?:(?!(?:and|or|before|after|until|while|when|for|with|without|in|on|at|by|the|a|an|attempts?|retries|minutes?|seconds?|hours?|days?|steps?|logs?|requests?|calls?)\b)[\p{L}-]+\s+){0,4}(?:test\s+)?(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b`;
    const unparsedCopularCaseNoun = new RegExp(String.raw`\bthere\s+(?:must|shall|should)\s+(?:not\s+)?be\s+(?:at least\s+)?[0-9][\d,._]*\s+${unparsedCaseNounPhrase}`, 'iu');
    const numericCaseRange = new RegExp(String.raw`(?<![\d-])\b(?:(?:between|entre)\s+[0-9][\d,._]*\s+(?:and|y)\s+[0-9][\d,._]*|[0-9][\d,._]*\s*(?:-|–|—|to|a)\s*[0-9][\d,._]*)\s+${unparsedCaseNounPhrase}`, 'iu');
    const matches = (clause: string): RegExpMatchArray[] => {
      const normalized = caseModifiers(clause);
      return [...normalized.matchAll(pattern), ...normalized.matchAll(caseFloorPattern),
        ...normalized.matchAll(numberFirstPattern), ...normalized.matchAll(numberFirstLowerBound),
        ...normalized.matchAll(numberFirstPlus), ...normalized.matchAll(numberFirstRequired),
        ...normalized.matchAll(numberFirstMandatoryAction), ...normalized.matchAll(modalFirstRequired),
        ...normalized.matchAll(modalCopularRequired),
        ...normalized.matchAll(verbFirstRequired), ...normalized.matchAll(spanishVerbFirstRequired)];
    };
    // RegExp matchAll always supplies index; its TypeScript declaration is broader than this API.
    const operativeMatches = (clause: string): { found: RegExpMatchArray[]; unresolved: boolean } => {
      // Several accepted phrasings overlap on one numeric token. Count that
      // token once, while retaining genuinely separate current or old floors.
      const positions = new Set<number>();
      const found = matches(clause).filter(match => {
        const position = match.index! + match[0].indexOf(match[1]);
        if (positions.has(position)) return false;
        positions.add(position);
        return true;
      });
      if (!allowHistoricalOverride || !affirmativeOverride(clause)) return { found, unresolved: false };
      const reverse = clause.match(/\b(?:instead of|rather than)\b/iu);
      if (reverse?.index !== undefined) {
        const current = found.filter(match => match.index! < reverse.index!);
        const old = found.filter(match => match.index! >= reverse.index! + reverse[0].length);
        const noCurrentMinimum = /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu
          .test(clause.slice(0, reverse.index));
        const noOldMinimum = /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu
          .test(clause.slice(reverse.index + reverse[0].length));
        return current.length === 1 && (old.length === 1 || old.length === 0 && noOldMinimum)
          || current.length === 0 && noCurrentMinimum && old.length === 1
          ? { found: current, unresolved: false }
          : { found, unresolved: true };
      }
      const replacement = clause.match(/\b(?:supersedes?|replaces?|sustituye|reemplaza|corrige)\b[\s\S]*?\b(?:with|by|por)\b/iu);
      if (!replacement || replacement.index === undefined) {
        const verb = clause.match(/\b(?:supersedes?|replaces?|sustituye|reemplaza)\b/iu);
        if (verb?.index === undefined) return { found, unresolved: false };
        const current = found.filter(match => match.index! < verb.index!);
        const old = found.filter(match => match.index! >= verb.index! + verb[0].length);
        const currentSide = clause.slice(0, verb.index);
        const oldSide = clause.slice(verb.index + verb[0].length);
        if (!/\b(?:current|new|actual|nuevo|vigente)\b/iu.test(currentSide)
          || !/\b(?:previous|prior|earlier|old|original|anterior|previo)\b/iu.test(oldSide)
          || current.length === 0 || old.length === 0) return { found, unresolved: false };
        // A second current-side count can be an alternative floor even when it
        // lacks its own "minimum" keyword and is absent from the floor matches.
        const competingCurrent = new RegExp(String.raw`\b(?:or|o)\s+(?:(?:at least|al menos)\s+)?[0-9][\d,._]*\s+${unparsedCaseNounPhrase}`, 'iu')
          .test(currentSide);
        if (competingCurrent) return { found, unresolved: true };
        return current.length === 1 && old.length === 1
          ? { found: current, unresolved: false } : { found, unresolved: true };
      }
      const oldStart = replacement.index;
      const currentStart = oldStart + replacement[0].length;
      const oldMatches = found.filter(match => match.index! >= oldStart && match.index! < currentStart);
      if (!oldMatches.length) return { found, unresolved: false };
      const target = clause.slice(currentStart);
      if (!found.some(match => match.index! >= currentStart)
        && !/\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu.test(target)) {
        return { found, unresolved: true };
      }
      return { found: found.filter(match => match.index! < oldStart
        || match.index! >= currentStart), unresolved: false };
    };
    // A total case count cannot prove a floor for every area. Scope only the
    // operative requirement; an explicit replacement may mention the old one.
    const scopedCaseFloor = binding.some(clause => operativeMatches(clause).found.some(match => {
      const before = clause.slice(0, match.index!);
      const after = clause.slice(match.index! + match[0].length);
      const scopedTail = after.replace(/^\s*(?:(?:are|is)\s+(?:required|needed|mandatory|obligatory)|must\s+be\s+(?:included|added|covered|implemented))\b/iu, '');
      return /^\s*(?:(?:in|for|across)\s+(?:each|every)(?:\s+of\s+[0-9][\d,._]*)?|per|por(?:\s+cada(?:\s+un[oa])?(?:\s+de\s+[0-9][\d,._]*)?)?|en\s+cada(?:\s+un[oa])?(?:\s+de\s+[0-9][\d,._]*)?)\s+\p{L}+/iu.test(scopedTail)
        || /^\s*(?:per\s+\p{L}+|(?:for|in|across)\s+(?:each|every)\s+\p{L}+|por(?:\s+cada)?\s+\p{L}+|en\s+cada\s+\p{L}+)\s*,\s*$/iu.test(before)
        || /\b(?:each|every)\s+\p{L}+(?:\s+\p{L}+){0,2}\s+(?:(?:must|shall|should)\s+(?:have|include|contain|cover|provide)|needs?(?:\s+to\s+(?:have|include|contain|cover|provide))?)\s*$/iu.test(before);
    }));
    // A per-area quantity cannot be represented by the one global minimum in
    // the gate record, even when a separate clause supplies a global count.
    const perAreaCaseCount = active.some(clause => {
      const replacement = allowHistoricalOverride && affirmativeOverride(clause)
        ? clause.match(/\b(?:supersedes?|replaces?|sustituye|reemplaza|corrige)\b[\s\S]*?\b(?:with|by|por)\b/iu) : undefined;
      const reverse = allowHistoricalOverride && affirmativeOverride(clause)
        ? clause.match(/\b(?:instead of|rather than)\b/iu) : undefined;
      const verb = allowHistoricalOverride && affirmativeOverride(clause)
        ? clause.match(/\b(?:supersedes?|replaces?|sustituye|reemplaza)\b/iu) : undefined;
      const currentBeforeVerb = verb?.index === undefined ? '' : clause.slice(0, verb.index);
      const operativeClause = replacement?.index !== undefined
        ? clause.slice(replacement.index + replacement[0].length)
        : reverse?.index !== undefined ? clause.slice(0, reverse.index)
          : verb?.index !== undefined && matches(currentBeforeVerb).length > 0 ? currentBeforeVerb : clause;
      return /\b(?:each|every|all|cada)\s+\p{L}+(?:\s+\p{L}+){0,2}(?:,\s*|\s+)(?:(?:must|shall|should)\s+(?:have|include|contain|cover|provide)\s+|(?:has|have|needs?)\s+to\s+(?:have|include|contain|cover|provide)\s+|(?:gets?|has|needs?|requires?|contains?|includes?|tiene|recibe|requiere|incluye)\s+)(?:(?:at least|a minimum of|minimum of|al menos|un m[ií]nimo de)\s+)?[0-9][\d,._]*\s+(?:(?:distinct|new|test|nuevos?|distintos?)\s+){0,3}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b/iu.test(operativeClause)
        || /\b[0-9][\d,._]*\s+(?:(?:distinct|new|test|nuevos?|distintos?)\s+){0,3}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\s+(?:per|for\s+each|in\s+each|por\s+cada|en\s+cada)\s+\p{L}+/iu.test(operativeClause);
    });
    const modalDenial = /\b(?:(?:should|must|may|might|could|would)\s+not|(?:shouldn|mustn|couldn|wouldn)['’]t)\s+(?:be\s+)?(?:require|need|required|needed|necessary|mandatory|obligatory)\b|\bno\s+(?:(?:se\s+)?deber[ií]a(?:n)?\s+)?(?:requerirse|requerir|necesitarse|ser\s+obligatori[oa]s?)\b|\bneeds?\s+not\s+(?:meet|have|require|include|satisfy)\b|\bneed(?:\s+not|n['’]t)\s+be\s+(?:included|added|covered|implemented)\b/iu;
    const nonBindingDirective = /\b(?:(?:do|does)\s+not|(?:don|doesn)['’]t|(?:should|must)\s+not|(?:shouldn|mustn)['’]t)\s+(?:treat|count|regard|consider|interpret|read)\s+(?:(?:that|this|it|these cases|those cases|these tests|those tests|(?:the|this|that)\s+(?:count|number|minimum|case floor))\s+)?(?:as|like)\s+(?:an?\s+)?(?:binding|hard|strict|required|mandatory|obligatory|minimum|floor|requirement)\b/iu;
    const tentative = /\b(?:may|might|could|possibly|perhaps)\s+(?:be\s+)?(?:require|need|required|needed|necessary|mandatory|obligatory|include|included|add|added|provide|provided|cover|covered|implement|implemented|have|enough|sufficient)\b|\b(?:should|would)\s+(?:be\s+(?:enough|sufficient)|suffice)\b|\b(?:puede|podr[ií]a(?:n|mos)?)\s+(?:ser\s+)?(?:necesari[oa]s?|requerid[oa]s?|requerirse|necesitarse|incluir|incluid[oa]s?|agregar|a[nñ]adir|cubrir)\b/iu;
    const adverbialNonbinding = /\b(?:not|(?:is|are|was|were)n['’]t)\s+(?:currently|yet|strictly|necessarily|actually)\s+(?:binding|required|needed|necessary|mandatory|obligatory)\b/iu;
    const negated = active.some(clause => matches(clause).length > 0
      && (adverbialNonbinding.test(clause)
        || /\b(?:never required|never needed|never mandatory|never obligatory|not required|aren't required|isn't required|no longer required|not necessary|not needed|not a requirement|not an obligation|(?:is|are) not (?:needed|necessary)|(?:isn't|aren't) (?:needed|necessary)|do not need|does not need|did not need|don't need|doesn't need|no need for|no need to (?:have|meet)|no requirement to have|no se requiere|no se necesitan?|no hacen? falta|no son necesarios|no es necesario)\b/iu.test(clause)
        || /\b(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b[^.!?;]*\b(?:is|are|es|son)\s+(?:not|no)\s+binding\b/iu.test(clause)
        || /\bit\s+(?:is\s+not|isn['’]t)\s+the\s+case\s+that\s+(?:(?:the|current)\s+){0,2}(?:at\s+least|minimum|no\s+fewer\s+than|no\s+less\s+than|[0-9])/iu.test(clause)
        || /\b(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\s+(?:(?:do|does)\s+not|(?:don['’]t|doesn['’]t))\s+have\s+to\s+be\s+(?:added|included|provided|covered|implemented)\b/iu.test(clause)
        || /\bno\s+(?:se\s+)?(?:requiere|requieren|necesita|necesitan|necesitamos|necesito|requerimos|requiero)\b/iu.test(clause)
        || modalDenial.test(clause)
        || nonBindingDirective.test(clause)
        || tentative.test(clause)
        || /\b(?:do|does|did)\s+not\s+require\b|\b(?:don['’]t|doesn['’]t|didn['’]t)\s+require\b|\bno\s+(?:requier(?:o|es|e|en)|requerimos|exig(?:o|es|e|en|imos))\b/iu.test(clause)
        || /\b(?:(?:do|does|did)\s+not|(?:don['’]t|doesn['’]t|didn['’]t))\s+(?:set|establish|impose|define|apply|enforce)\b.*\b(?:minimum|m[ií]nimo)\b/iu.test(clause)
        || /\bnot\s+an?\s+(?:hard|strict|binding)\s+(?:requirement|minimum|rule)\b|\bnon[- ]?binding\b/iu.test(clause)
        || /\b(?:isn|aren|wasn|weren)['’]t\s+(?:an?\s+)?(?:(?:hard|strict|binding)\s+)?(?:requirement|obligation|minimum)\b/iu.test(clause)
        || /\b(?:not (?:mandatory|obligatory)|(?:isn't|aren't) (?:mandatory|obligatory)|no (?:es|son) obligatori[oa]s?|optional|non[- ]?mandatory|voluntary|opcional(?:es)?|voluntari[oa]s?|(?:is|are|was|were) (?:not )?unnecessary|(?:es|son) innecesari[oa]s?)\b/iu.test(clause)));
    const hasMinimum = (clause?: string): boolean => !!clause
      && matches(clause).length > 0;
    const adjacentDenial = activeIndices.some(index => {
      const clause = clauses[index];
      return /^\s*(?:(?:this|that|it|they|these cases|those cases|these tests|those tests|the minimum|that minimum|(?:the|this|that) case floor|esto|eso|estos casos|esas pruebas|este m[ií]nimo|ese m[ií]nimo)\b|(?:the|these|those)\s+[0-9][\d,._]*\s+(?:(?:distinct|new|test)\s+){0,3}(?:cases?|tests?|controls?)\b|(?:is|are|was|were|do|does|should|must)\s+not\b|(?:isn|aren|wasn|weren|don|doesn|shouldn|mustn)['’]t\b)/iu.test(clause)
        && (adverbialNonbinding.test(clause)
          || /\b(?:not (?:(?:considered|regarded|treated)\s+(?:as\s+)?)?binding|not required|not necessary|not needed|not mandatory|not a requirement|not an? obligation|unnecessary|innecesari[oa]s?|(?:isn|aren|wasn|weren)['’]t\s+(?:an?\s+)?(?:binding|required|needed|necessary|mandatory|obligatory|requirement|obligation|minimum)|no (?:es|son) obligatori[oa]s?|no se requiere|no es necesario)\b/iu.test(clause)
          || nonBindingDirective.test(clause)
          || /^\s*(?:(?:this|that|the)\s+(?:minimum|lower bound|case floor|test budget)|(?:this|that|it)\s+is)\b[^.!?;]*\b(?:optional|non[- ]?mandatory|voluntary|opcional|voluntario)\b/iu.test(clause))
        && [index - 1, index + 1].some(neighbor => activeIndexSet.has(neighbor) && hasMinimum(clauses[neighbor]));
    });
    const rangeAmbiguous = active.some(clause => numericCaseRange.test(clause));
    const additiveUnparsed = /\b(?:and|plus|with|y|m[aá]s)\s+[0-9][\d,._]*\s+(?:(?:distinct|new|strengthened|independent|different)\s+){0,2}(?:additional|extra|more|adicionales?|extras?)\s+(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b/iu;
    const unparsedMinimum = active.some(clause => additiveUnparsed.test(clause)
      || (matches(clause).length === 0
      && (wordNumberFloor.test(clause) || wordNumberFirstRequired.test(clause)
        || deniedWrittenFloor.test(clause)
        || /\b(?:need|needs|require|requires)\s+[0-9][\d,._]*\s+(?:more|additional|extra)\s+(?:(?:distinct|unique|independent|different|new|strengthened|test)\s+){0,4}(?:cases?|tests?|controls?)\b/iu.test(clause)
        || /\b(?:must|shall|should|may|might|could|needs? to|has to|have to)\s+(?:not\s+)?(?:include|add|provide|contain|cover|implement|have)\s+(?:at least\s+)?[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different)\s+)?(?:(?:new\s+or\s+strengthened|strengthened|new)\s+)?(?:(?:distinct|unique|independent|different)\s+)?(?:test\s+cases?|cases|tests|controls)\b/iu.test(clause)
        || /\b(?:more than|over|greater than|m[aá]s de|superior a)\s+[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different|new|strengthened|test|de|prueba|nuevos?|nuevas?|distintos?|distintas?)\s+){0,5}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b/iu.test(clause)
        || (/\b(?:minimum|m[ií]nimo|case\s+floor)\b/iu.test(clause)
        && /[0-9][\d,._]*/u.test(clause)
        && /\b(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b/iu.test(clause))
        || /\b[0-9][\d,._]*\s+(?:(?:distinct|unique|independent|different|new|strengthened|test|de|prueba|nuevos?|nuevas?)\s+){0,4}(?:cases?|tests?|controls?|casos?|pruebas?|controles?)\b[^.!?;]*\b(?:must|should|needs?|required|mandatory|obligatory|debe(?:n)?|obligatori[oa]s?)\b/iu.test(clause)
        || unparsedCopularCaseNoun.test(clause))));
    const interrogativeMinimum = active.some(clause => hasMinimum(clause)
      && (/[?¿]/u.test(clause)
        || /\b(?:asks?|asked|question(?:s|ed)?|unclear|uncertain|unsure|unresolved)\s+(?:us\s+)?whether\b/iu.test(clause)
        || /^\s*(?:should|must|do|does|did|can|could|would|may|might)\s+(?:we|you|they|i|it|there|this|that|the|a|an|at least)\b/iu.test(clause)));
    const futureReaffirmation = clauses.some(clause => futureConditional.test(clause)
      && matches(clause).length > 0)
      && clauses.some(clause => /\b(?:same|that|this|este|ese)\s+(?:minimum|case\s+floor|lower\s+bound|case\s+count|count|number|m[ií]nimo|recuento|cantidad)\b[^.!?;]*\b(?:applies|required|in\s+force|rige|aplica|vigente)\b[^.!?;]*\b(?:now|currently|ahora|actualmente)\b/iu.test(clause));
    // A future condition and a present floor in either order share one clause.
    // A trailing "if" must not turn a conditional floor into a current minimum.
    const mixedTemporalFloor = clauses.some(clause => {
      const conditional = futureConditional.exec(clause);
      if (!conditional || matches(clause).length === 0) return false;
      const before = clause.slice(0, conditional.index);
      const remainder = clause.slice(conditional.index + conditional[0].length);
      const present = /\b(?:now|currently|today|ahora|actualmente|hoy)\b/iu;
      return matches(before).length > 0 && present.test(before)
        || matches(remainder).length > 0 && present.test(remainder);
    });
    const operative = binding.map(operativeMatches);
    const values = operative.flatMap(({ found }) => found.map(match => {
      const literal = match[1];
      const separators = [...literal.matchAll(/(?<=\d)[.,_](?=\d)/gu)].map(match => match[0]);
      const expectedGrouping = /^es(?:-|$)/iu.test(issueLocale) ? '.'
        : /^en(?:-|$)/iu.test(issueLocale) ? ',' : undefined;
      const localeCompatible = new Set(separators).size <= 1
        && separators.every(separator => separator === '_' || separator === expectedGrouping);
      const canonical = localeCompatible ? canonicalSddNumericLiteral(literal, true) : undefined;
      return canonical === undefined ? Number.NaN : Number(canonical);
    }));
    const unique = [...new Set(values)];
    const outOfRangeExplicit = unique.some(value => !Number.isSafeInteger(value)
      || value < 1 || value > SDD_MAX_EXPLICIT_CASE_MINIMUM);
    const unresolvedHistory = unique.length === 0 && !explicitlyNone && clauses.some(clause =>
      historicalClause(clause) && !stillCurrent.test(clause)
      && (historicalMinimum.test(clause) || wordNumberFloor.test(clause)
        || pastVerbFirstCaseRequirement.test(clause)
        || wordNumberFirstRequired.test(clause) || matches(clause)
        .some(match => /^there\s+(?:must|shall|should)\s+be\b/iu.test(match[0])
          || historicalCaseRequirement.test(clause.slice(match.index! + match[0].length))))
      && !explicitlyAbsentHistoricalMinimum.test(clause));
    if (negated || adjacentDenial || scopedCaseFloor || perAreaCaseCount || rangeAmbiguous || unparsedMinimum || interrogativeMinimum || futureReaffirmation || mixedTemporalFloor || unresolvedHistory
      || (unique.length === 0 && recommended.some(clause => matches(clause).length > 0))
      || operative.some(result => result.unresolved) || unique.some(value => !Number.isSafeInteger(value)
      || value < 1 || value > SDD_MAX_EXPLICIT_CASE_MINIMUM) || unique.length > 1 || (explicitlyNone && unique.length > 0)) {
      return { status: 'ambiguous', ...(outOfRangeExplicit ? { outOfRangeExplicit: true } : {}),
        ...(scopedCaseFloor || perAreaCaseCount ? { scopedCaseFloor: true } : {}) };
    }
    return unique.length === 1 ? { status: 'minimum', value: unique[0] } : { status: 'none' };
  };
  const publicMinimum = (assessment: ParsedSddCaseMinimum): SddCaseMinimum => assessment.status === 'minimum'
    ? { status: 'minimum', value: assessment.value } : { status: assessment.status };
  const issue = minimum(visibleIssueProse(issueText));
  const resolution = [...authorizedAnswers].reverse().map(answer => {
    const visibleAnswer = visibleIssueProse(answer);
    const bare = /^[\d,._]+$/u.test(answer.trim()) ? canonicalSddNumericLiteral(answer) : undefined;
    const override = affirmativeOverride(visibleAnswer);
    const result = bare === undefined ? minimum(visibleAnswer, override) : minimum(`At least ${bare} distinct cases.`);
    return { result, answer: visibleAnswer, override };
  })
    .find(({ result, answer }) => result.status !== 'none'
      || /\b(?:no minimum|without a minimum|sin m[ií]nimo|sin un m[ií]nimo)\b/iu.test(answer));
  if (!resolution) return publicMinimum(issue);
  if (issue.scopedCaseFloor && !resolution.override) return { status: 'ambiguous' };
  if (issue.status === 'minimum' && !resolution.override && (resolution.result.status !== 'minimum'
    || resolution.result.value !== issue.value)) return { status: 'ambiguous' };
  if (issue.status === 'ambiguous' && resolution.result.status === 'none' && !resolution.override) {
    return { status: 'ambiguous' };
  }
  if (issue.outOfRangeExplicit && !resolution.override) return { status: 'ambiguous' };
  return publicMinimum(resolution.result);
}

/** Count newly defined case identities; the immutable owner cannot redefine a retained case ID. */
export function countNewDistinctSddCases(markdown: string, reservedCaseIds: readonly string[]): number {
  return countNewDistinctSddCaseIds(readSddCaseInventoryIds(markdown), reservedCaseIds);
}

export function countNewDistinctSddCaseIds(validatedDraftCaseIds: readonly string[], reservedCaseIds: readonly string[]): number {
  const reserved = new Set(reservedCaseIds);
  return new Set(validatedDraftCaseIds.filter(id => !reserved.has(id))).size;
}
