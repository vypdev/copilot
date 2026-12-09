import { createHash } from 'node:crypto';
import { SETUP_PUBLISHER_INVENTORY_LIMITS as limits, SetupPublisherInventoryError,
  type SetupPublisherInventoryDocument, type SetupPublisherInventoryEdge, type SetupPublisherInventoryFile,
  type SetupPublisherInventoryInput, type SetupPublisherInventoryLocator, type SetupPublisherInventoryReviewAuthority,
  type SetupPublisherInventoryReviewFact, type SetupPublisherInventoryReviewRecord, type SetupPublisherInventoryUnit,
  type SetupPublisherInventoryWorkflow, type SetupPublisherHumanReviewPolicy } from '../../domain/setup_publisher_inventory_review';

type RecordValue = Record<string, unknown>;
const sha = /^[a-f0-9]{40}$/u, digest = /^[a-f0-9]{64}$/u;
const coordinate = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/u;
const identity = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u;
const jobIdentity = /^(?:[a-f0-9]{32}:)?(?:[A-Za-z_][A-Za-z0-9_-]*)?$/u;
const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/u;
const fileFields = ['path', 'mode', 'blob', 'contentSha256'];
const object = (v: unknown): v is RecordValue => v !== null && typeof v === 'object' && !Array.isArray(v);
const exact = (v: unknown, fields: readonly string[]): v is RecordValue => object(v)
  && Object.keys(v).length === fields.length && fields.every(k => Object.prototype.hasOwnProperty.call(v, k));
const positive = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
const matches = (v: unknown, pattern: RegExp): v is string => typeof v === 'string' && pattern.test(v);
const member = (v: unknown, values: readonly string[]): v is string => typeof v === 'string' && values.includes(v);
const invalid = (): never => { throw new SetupPublisherInventoryError('invalid-document'); };
const disallowedPathFormat = /(?![\u200c\u200d])\p{Cf}/u;
const text = (v: unknown, maximum: number = limits.explanationBytes): v is string => typeof v === 'string'
  && v.length > 0 && Buffer.byteLength(v, 'utf8') <= maximum && !/\p{Cc}/u.test(v) && validUnicode(v);
const path = (v: unknown): v is string => text(v, 512) && !v.includes('\\') && !disallowedPathFormat.test(v)
  && v.split('/').every(p => p !== '' && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
const workflowPath = (v: unknown): v is string => path(v) && /^\.github\/workflows\/[^/]+\.ya?ml$/iu.test(v);
const branch = (v: unknown): v is string => text(v, 240) && !/\p{Cf}/u.test(v)
  && !/[~^:?*\\\s]/u.test(v) && !v.includes('[') && !v.includes('..')
  && !v.includes('@{') && v.split('/').every(p => p !== '' && !p.startsWith('.') && !p.endsWith('.') && !p.endsWith('.lock'));
const hash = (v: string): string => createHash('sha256').update(v, 'utf8').digest('hex');
const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

function validUnicode(value: string): boolean {
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) return false;
  }
  return true;
}
function frozen<T>(value: T): T {
  if (value !== null && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}

/** One canonical representation; no duplicate keys, unsafe number aliases or Unicode repair. */
export function canonicalPublisherInventoryJson(value: unknown): string {
  const sort = (v: unknown, depth: number): unknown => {
    if (depth > limits.depth) return invalid();
    if (typeof v === 'string') { if (!validUnicode(v)) return invalid(); return v; }
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') { if (!Number.isSafeInteger(v)) return invalid(); return v; }
    if (Array.isArray(v)) return v.map(item => sort(item, depth + 1));
    if (!object(v) || Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return invalid();
    return Object.fromEntries(Object.keys(v).sort(compare).map(key => {
      if (!validUnicode(key)) return invalid();
      return [key, sort(v[key], depth + 1)];
    }));
  };
  return JSON.stringify(sort(value, 0), null, 2) + '\n';
}

export const publisherInventorySha256 = (value: unknown): string => hash(canonicalPublisherInventoryJson(value));

/** Internal inspection usage starts at zero; byte costs are measured, never supplied by inventory input. */
export function advanceSetupPublisherInventoryWork(usage: Readonly<{ visits: number; bytes: number }>,
  inspectedBytes: number): Readonly<{ visits: number; bytes: number }> {
  const next = { visits: usage.visits + 1, bytes: usage.bytes + inspectedBytes };
  if (next.visits > limits.workVisits || next.bytes > limits.workBytes) {
    throw new SetupPublisherInventoryError('unresolved-closure');
  }
  return Object.freeze(next);
}

/** Independent eligibility configuration; a review body cannot supply this policy. */
export function parseSetupPublisherHumanReviewPolicy(source: string): SetupPublisherHumanReviewPolicy {
  const unavailable = (): never => { throw new SetupPublisherInventoryError('review-unavailable'); };
  if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > limits.humanPolicyBytes) return unavailable();
  let value: unknown;
  try { value = JSON.parse(source); } catch { return unavailable(); }
  if (!exact(value, ['schemaVersion', 'kind', 'humanReviewerActorIds']) || value.schemaVersion !== 1
    || value.kind !== 'bugbot-publisher-human-reviewer-policy' || !Array.isArray(value.humanReviewerActorIds)
    || value.humanReviewerActorIds.length === 0 || value.humanReviewerActorIds.length > limits.humanReviewers
    || value.humanReviewerActorIds.some((id, index, ids) => !positive(id) || index > 0 && ids[index - 1] >= id)
    || canonicalPublisherInventoryJson(value) !== source) return unavailable();
  return frozen(value) as unknown as SetupPublisherHumanReviewPolicy;
}

export interface PublisherInventoryConditionReference {
  readonly context: 'env' | 'inputs' | 'vars' | 'github';
  readonly name?: string;
}

/** Parse the finite condition profile for input closure; never evaluate it. */
export function publisherInventoryConditionReferences(value: unknown): readonly PublisherInventoryConditionReference[] {
  const unresolved = (): never => { throw new SetupPublisherInventoryError('unresolved-closure'); };
  if (value === undefined || value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return [];
  if (typeof value !== 'string') return unresolved();
  let source = value.trim();
  if (source.startsWith('${{')) {
    if (!source.endsWith('}}')) return unresolved();
    source = source.slice(3, -2).trim();
  }
  type Token = { kind: 'word' | 'string' | 'number' | 'operator'; value: string };
  const tokens: Token[] = [];
  for (let offset = 0; offset < source.length;) {
    if (/\s/u.test(source[offset])) { offset++; continue; }
    if (tokens.length >= 10_000) return unresolved();
    if (source[offset] === "'") {
      let literal = '', closed = false; offset++;
      while (offset < source.length) {
        if (source[offset] !== "'") { literal += source[offset++]; continue; }
        if (source[offset + 1] === "'") { literal += "'"; offset += 2; continue; }
        offset++; closed = true; break;
      }
      if (!closed) return unresolved();
      tokens.push({ kind: 'string', value: literal }); continue;
    }
    const remaining = source.slice(offset), word = /^[A-Za-z_][A-Za-z0-9_-]*/u.exec(remaining);
    if (word) { tokens.push({ kind: 'word', value: word[0] }); offset += word[0].length; continue; }
    const number = /^-?(?:0[xX][0-9a-fA-F]+|(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/u.exec(remaining);
    if (number) { tokens.push({ kind: 'number', value: number[0] }); offset += number[0].length; continue; }
    const operator = ['&&', '||', '==', '!=', '<=', '>=', '!', '<', '>', '(', ')', '[', ']', '.', ','].find(v => remaining.startsWith(v));
    if (!operator) return unresolved();
    tokens.push({ kind: 'operator', value: operator }); offset += operator.length;
  }
  let cursor = 0;
  const peek = () => tokens[cursor];
  const operator = (value: string): boolean => peek()?.kind === 'operator' && peek().value === value;
  const take = (expected: string): void => { if (!operator(expected)) return unresolved(); cursor++; };
  const binary = new Map([['||', 1], ['&&', 2], ['==', 3], ['!=', 3], ['<', 4], ['<=', 4], ['>', 4], ['>=', 4]]);
  const functions = new Map<string, readonly [number, number]>([
    ['contains', [2, 2]], ['startswith', [2, 2]], ['endswith', [2, 2]], ['format', [1, 10_000]],
    ['join', [1, 2]], ['tojson', [1, 1]], ['fromjson', [1, 1]],
    ['always', [0, 0]], ['success', [0, 0]], ['failure', [0, 0]], ['cancelled', [0, 0]],
  ]);
  const references = new Map<string, PublisherInventoryConditionReference>();
  function expression(minimum: number, depth: number): void {
    if (depth > 64) return unresolved();
    unary(depth);
    while (true) {
      const priority = peek()?.kind === 'operator' ? binary.get(peek().value) : undefined;
      if (priority === undefined || priority < minimum) break;
      cursor++; expression(priority + 1, depth + 1);
    }
  }
  function unary(depth: number): void {
    if (depth > 64) return unresolved();
    if (operator('!')) { cursor++; unary(depth + 1); return; }
    const data = primary(depth);
    while (operator('.') || operator('[')) {
      if (!data) return unresolved();
      if (operator('.')) {
        cursor++; if (peek()?.kind !== 'word') return unresolved(); cursor++;
      } else { cursor++; expression(0, depth + 1); take(']'); }
    }
  }
  function primary(depth: number): boolean {
    const token = peek(); if (!token) return unresolved();
    if (token.kind === 'operator' && token.value === '(') { cursor++; expression(0, depth + 1); take(')'); return true; }
    if (token.kind === 'string' || token.kind === 'number') { cursor++; return true; }
    if (token.kind !== 'word') return unresolved();
    cursor++;
    const name = token.value.toLowerCase();
    if (['true', 'false', 'null'].includes(name)) return true;
    if (operator('(')) {
      const arity = functions.get(name); if (!arity) return unresolved();
      cursor++; let count = 0;
      if (!operator(')')) {
        while (true) {
          expression(0, depth + 1); count++;
          if (!operator(',')) break;
          cursor++;
        }
      }
      take(')'); if (count < arity[0] || count > arity[1]) return unresolved();
      return true;
    }
    if (!['env', 'inputs', 'vars', 'github'].includes(name)) return unresolved();
    let key: string | undefined;
    if (operator('.')) {
      cursor++; if (peek()?.kind !== 'word') return unresolved(); key = peek().value; cursor++;
    } else if (operator('[')) {
      cursor++; if (peek()?.kind !== 'string') return unresolved(); key = peek().value; cursor++; take(']');
    } else if (name !== 'vars') return unresolved();
    const reference = { context: name as PublisherInventoryConditionReference['context'], ...(key !== undefined && { name: key }) };
    references.set(`${name}:${key ?? ''}`, Object.freeze(reference));
    return false;
  }
  expression(0, 0);
  if (cursor !== tokens.length) return unresolved();
  return Object.freeze([...references.values()]);
}

export function parseSetupPublisherInventoryLocator(value: unknown): SetupPublisherInventoryLocator {
  if (!exact(value, ['pullRequest', 'head', 'documentSha256']) || !positive(value.pullRequest)
    || !matches(value.head, sha) || !matches(value.documentSha256, digest)) return invalid();
  return Object.freeze({ pullRequest: value.pullRequest, head: value.head, documentSha256: value.documentSha256 });
}

function array(v: unknown, maximum: number): unknown[] {
  if (!Array.isArray(v) || v.length > maximum) return invalid();
  return v;
}
function file(v: RecordValue): void {
  if (!path(v.path) || !member(v.mode, ['100644', '100755'])
    || !matches(v.blob, sha) || !matches(v.contentSha256, digest)) invalid();
}
function orderedUnique<T>(values: readonly T[], key: (v: T) => string): void {
  let last: string | undefined;
  for (const value of values) {
    const name = key(value);
    // Strict exact ordering also rejects every duplicate, without treating
    // distinct immutable Git paths as filesystem-dependent case aliases.
    if (last !== undefined && compare(last, name) >= 0) invalid();
    last = name;
  }
}
function workflow(v: unknown): SetupPublisherInventoryWorkflow {
  if (!exact(v, [...fileFields, 'entryUnits', 'disposition']) || !workflowPath(v.path)
    || !member(v.disposition, ['non-producer', 'serialized-producer', 'incompatible', 'unresolved'])) return invalid();
  file(v);
  const entries = array(v.entryUnits, limits.units);
  if (!entries.length || entries.some(id => !matches(id, identity))) return invalid();
  orderedUnique(entries as string[], s => s);
  return v as unknown as SetupPublisherInventoryWorkflow;
}
function unit(v: unknown): SetupPublisherInventoryUnit {
  if (!exact(v, [...fileFields, 'id', 'kind', 'repositoryId', 'repository', 'commit', 'tree', 'behavior'])
    || !matches(v.id, identity) || !positive(v.repositoryId) || !matches(v.repository, coordinate)
    || !matches(v.commit, sha) || !matches(v.tree, sha) || !text(v.behavior)
    || !member(v.kind, ['workflow', 'action', 'reusable-workflow', 'composite-action', 'node-entrypoint', 'shell-program', 'data-file'])) return invalid();
  file(v); return v as unknown as SetupPublisherInventoryUnit;
}
export const publisherInventoryEdgeIdentity = (v: SetupPublisherInventoryEdge): string => `${v.from}\0${v.to}\0${v.role}`;
function edge(v: unknown): SetupPublisherInventoryEdge {
  if (!exact(v, ['from', 'to', 'role']) || !matches(v.from, identity) || !matches(v.to, identity)
    || !text(v.role, 200)) return invalid();
  return v as unknown as SetupPublisherInventoryEdge;
}
function input(v: unknown): SetupPublisherInventoryInput {
  if (!exact(v, ['id', 'workflow', 'job', 'step', 'input', 'origin', 'sourceFingerprint']) || !matches(v.id, identity)
    || !workflowPath(v.workflow) || typeof v.job !== 'string' || v.job.length > 128 || !matches(v.job, jobIdentity)
    || !Number.isSafeInteger(v.step) || Number(v.step) < 0 || Number(v.step) > 10_000
    || (v.job === '' || /^[a-f0-9]{32}:$/u.test(v.job)) && v.step !== 0
    || !text(v.input, 200) || !matches(v.sourceFingerprint, digest)
    || !member(v.origin, ['literal', 'default', 'workflow-env', 'job-env', 'step-env', 'repository-variable', 'organization-variable',
      'input-vars-json', 'symbolic-secret'])) return invalid();
  return v as unknown as SetupPublisherInventoryInput;
}

/** Parse the independently read document, not proposal-provided review DTOs. */
export function parseSetupPublisherInventoryDocument(source: string): SetupPublisherInventoryDocument {
  if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > limits.bytes) return invalid();
  let v: unknown;
  try { v = JSON.parse(source); } catch { return invalid(); }
  if (!exact(v, ['schemaVersion', 'kind', 'destination', 'publisher', 'workflowSetSha256', 'workflows', 'units', 'edges', 'inputs'])
    || v.schemaVersion !== 1 || v.kind !== 'bugbot-publisher-producer-inventory-review' || !matches(v.workflowSetSha256, digest)) return invalid();
  const target = v.destination, publisher = v.publisher;
  if (!exact(target, ['repositoryId', 'repository', 'defaultBranch', 'head', 'tree']) || !positive(target.repositoryId)
    || !matches(target.repository, coordinate) || !branch(target.defaultBranch) || !matches(target.head, sha) || !matches(target.tree, sha)) return invalid();
  if (!exact(publisher, ['repositoryId', 'commit', 'workflowSha256', 'actionManifestSha256', 'actionBundleSha256', 'contractSha256'])
    || !positive(publisher.repositoryId) || !matches(publisher.commit, sha)
    || ['workflowSha256', 'actionManifestSha256', 'actionBundleSha256', 'contractSha256'].some(k => !matches(publisher[k], digest))) return invalid();
  const workflows = array(v.workflows, limits.workflows).map(workflow), units = array(v.units, limits.units).map(unit);
  const edges = array(v.edges, limits.edges).map(edge), inputs = array(v.inputs, limits.inputs).map(input);
  orderedUnique(workflows, w => w.path); orderedUnique(units, u => u.id);
  orderedUnique(edges, publisherInventoryEdgeIdentity); orderedUnique(inputs, i => i.id);
  const ids = new Set(units.map(u => u.id)), paths = new Set(workflows.map(w => w.path));
  if (edges.some(e => !ids.has(e.from) || !ids.has(e.to)) || workflows.some(w => w.entryUnits.some(id => !ids.has(id)))
    || inputs.some(i => !paths.has(i.workflow))) return invalid();
  const inputKeys = inputs.map(i => `${i.workflow}\0${i.job}\0${i.step}\0${i.input}\0${i.origin}`);
  if (new Set(inputKeys).size !== inputKeys.length || canonicalPublisherInventoryJson(v) !== source) return invalid();
  return frozen(v) as unknown as SetupPublisherInventoryDocument;
}

export function publisherInventoryWorkflowSetSha256(files: readonly SetupPublisherInventoryFile[]): string {
  return publisherInventorySha256([...files].sort((a, b) => compare(a.path, b.path)).map(({ path, mode, blob, contentSha256 }) =>
    ({ path, mode, blob, contentSha256 })));
}

/** Closed contract description plus the independently selected publisher code identity. */
export function publisherInventoryContractSha256(source: Omit<SetupPublisherInventoryDocument['publisher'], 'contractSha256'>): string {
  return publisherInventorySha256({ kind: 'bugbot-status-publisher-contract', schemaVersion: 1, source,
    lane: 'copilot-bugbot-status-{repositoryId}-{pullRequest}', cancelInProgress: false, queue: 'max',
    wakeup: 'source-authorized', privateRead: 'deny-on-unavailable', lastVerified: 'preserve' });
}

export function assertSetupPublisherInventoryBindings(document: SetupPublisherInventoryDocument, observed: {
  readonly destination: SetupPublisherInventoryDocument['destination'];
  readonly publisher: SetupPublisherInventoryDocument['publisher'];
  readonly workflows: readonly SetupPublisherInventoryFile[];
}): void {
  if (publisherInventorySha256(document.destination) !== publisherInventorySha256(observed.destination)
    || publisherInventorySha256(document.publisher) !== publisherInventorySha256(observed.publisher)
    || document.workflowSetSha256 !== publisherInventoryWorkflowSetSha256(observed.workflows)
    || document.workflowSetSha256 !== publisherInventoryWorkflowSetSha256(document.workflows)) {
    throw new SetupPublisherInventoryError('binding-mismatch');
  }
}

/** Bind authenticated facts at the pure plan boundary; serialized proposals cannot supply these facts. */
export function setupPublisherInventoryFactForPlan(locator: SetupPublisherInventoryLocator,
  fact: SetupPublisherInventoryReviewFact | undefined, files: readonly { readonly path: string; readonly mode: string; readonly content: string }[]): SetupPublisherInventoryReviewFact {
  if (!fact || !exact(fact, ['pullRequest', 'head', 'base', 'documentSha256', 'workflowSetSha256', 'closureSha256',
    'contractSha256', 'decisionsSha256', 'approvals', 'workflows']) || fact.pullRequest !== locator.pullRequest
    || fact.head !== locator.head || fact.documentSha256 !== locator.documentSha256 || !matches(fact.base, sha)
    || [fact.workflowSetSha256, fact.closureSha256, fact.contractSha256, fact.decisionsSha256].some(d => !matches(d, digest))
    || !Array.isArray(fact.approvals) || !fact.approvals.length || fact.approvals.length > 1000
    || fact.approvals.some(a => !exact(a, ['reviewId', 'actorId', 'actorLogin']) || !positive(a.reviewId)
      || !positive(a.actorId) || !matches(a.actorLogin, login)) || !Array.isArray(fact.workflows)
    || fact.workflows.length !== files.length) throw new SetupPublisherInventoryError('review-required');
  if (new Set(fact.approvals.map(a => a.reviewId)).size !== fact.approvals.length
    || new Set(fact.approvals.map(a => a.actorId)).size !== fact.approvals.length
    || new Set(fact.approvals.map(a => a.actorLogin.toLowerCase())).size !== fact.approvals.length) {
    throw new SetupPublisherInventoryError('review-required');
  }
  const observed = files.map(f => {
    if (!workflowPath(f.path) || !member(f.mode, ['100644', '100755']) || typeof f.content !== 'string') return invalid();
    return { path: f.path, mode: f.mode as '100644' | '100755', contentSha256: hash(f.content),
      blob: createHash('sha1').update(`blob ${Buffer.byteLength(f.content, 'utf8')}\0`).update(f.content, 'utf8').digest('hex') };
  });
  if (publisherInventoryWorkflowSetSha256(observed) !== fact.workflowSetSha256) throw new SetupPublisherInventoryError('binding-mismatch');
  const paths = [...files.map(f => f.path)].sort(compare);
  if (fact.workflows.some((w, i) => !exact(w, ['path', 'disposition']) || w.path !== paths[i]
    || !member(w.disposition, ['non-producer', 'serialized-producer', 'incompatible', 'unresolved']))) return invalid();
  if (fact.workflows.some(w => w.disposition === 'incompatible')) throw new SetupPublisherInventoryError('incompatible-producer');
  if (fact.workflows.some(w => w.disposition === 'unresolved')) throw new SetupPublisherInventoryError('unresolved-closure');
  return frozen(JSON.parse(JSON.stringify(fact))) as SetupPublisherInventoryReviewFact;
}

const statementStart = '<!-- copilot:publisher-inventory-review:v2 -->';
const statementEnd = '<!-- /copilot:publisher-inventory-review:v2 -->';
function approvedStatement(body: string, document: SetupPublisherInventoryDocument, documentSha256: string,
  reviewerActorId: number): string | undefined {
  if (typeof body !== 'string' || Buffer.byteLength(body, 'utf8') > 65_536 || body.split(statementStart).length !== 2
    || body.split(statementEnd).length !== 2) return undefined;
  const begin = body.indexOf(statementStart) + statementStart.length, end = body.indexOf(statementEnd);
  if (end <= begin) return undefined;
  const statement = body.slice(begin, end).trim();
  // The closed personal-review attestation has exactly eight flat key tokens.
  // Duplicate/escaped duplicate keys cannot disappear under JSON.parse.
  if ((statement.match(/"(?:[^"\\]|\\.)*"\s*:/gu) ?? []).length !== 8) return undefined;
  let v: unknown;
  try { v = JSON.parse(statement); } catch { return undefined; }
  const accepted = exact(v, ['kind', 'decision', 'documentSha256', 'destinationRepositoryId', 'destinationHead',
    'publisherContractSha256', 'reviewerActorId', 'reviewerAttestation'])
    && v.kind === 'bugbot-publisher-inventory-review' && v.decision === 'compatible' && v.documentSha256 === documentSha256
    && v.destinationRepositoryId === document.destination.repositoryId && v.destinationHead === document.destination.head
    && v.publisherContractSha256 === document.publisher.contractSha256 && v.reviewerActorId === reviewerActorId
    && v.reviewerAttestation === 'independent-human-personal-review';
  return accepted ? publisherInventorySha256(v) : undefined;
}

/** Provider Bot principals are ineligible. User type alone does not establish personal review. */
export function publisherInventoryActorLogin(actorType: unknown, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (actorType === 'Bot') return /^[A-Za-z0-9][A-Za-z0-9-]{0,99}(?:\[bot\])?$/u.test(value);
  return actorType === 'User' && login.test(value);
}

/** Reduce authenticated review decisions; generic comments cannot renew or revoke an approval. */
export function decideSetupPublisherInventoryReview(document: SetupPublisherInventoryDocument, locator: SetupPublisherInventoryLocator,
  authority: SetupPublisherInventoryReviewAuthority): Pick<SetupPublisherInventoryReviewFact, 'approvals' | 'decisionsSha256'> {
  parseSetupPublisherInventoryLocator(locator);
  if (publisherInventorySha256(document) !== locator.documentSha256) throw new SetupPublisherInventoryError('binding-mismatch');
  const unavailable = (): never => { throw new SetupPublisherInventoryError('review-unavailable'); };
  if (authority.complete !== true || !positive(authority.authorId) || authority.reviews.length > 1000
    || authority.preparingActorIds.some(id => !positive(id)) || new Set(authority.preparingActorIds).size !== authority.preparingActorIds.length) return unavailable();
  const root = authority.humanReviewPolicy;
  if (!exact(root, ['repositoryId', 'commit', 'contentSha256', 'policy']) || !positive(root.repositoryId)
    || !matches(root.commit, sha) || !matches(root.contentSha256, digest)) return unavailable();
  let humanPolicy: SetupPublisherHumanReviewPolicy;
  try { humanPolicy = parseSetupPublisherHumanReviewPolicy(canonicalPublisherInventoryJson(root.policy)); }
  catch { return unavailable(); }
  if (root.repositoryId !== document.destination.repositoryId || root.commit !== document.destination.head
    || root.contentSha256 !== publisherInventorySha256(humanPolicy)) throw new SetupPublisherInventoryError('binding-mismatch');
  const humanReviewPolicy = { repositoryId: root.repositoryId, commit: root.commit,
    contentSha256: root.contentSha256, policy: humanPolicy };
  const humanActors = new Set(humanPolicy.humanReviewerActorIds);
  const reviewers = new Map(authority.reviewers.map(actor => [actor.id, actor]));
  if (reviewers.size !== authority.reviewers.length || authority.reviewers.some(actor => !positive(actor.id) || !matches(actor.login, login)
    || !['admin', 'write', 'read', 'none', 'unavailable'].includes(actor.permission))) return unavailable();
  const decisions = new Map<number, SetupPublisherInventoryReviewRecord>(), reviewIds = new Set<number>();
  const actors = new Map<number, string>();
  for (const review of authority.reviews) {
    if (!positive(review.id) || reviewIds.has(review.id) || !positive(review.actorId) || !publisherInventoryActorLogin(review.actorType, review.actorLogin)
      || !['User', 'Bot'].includes(review.actorType) || !['PENDING', 'COMMENTED', 'APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)
      || typeof review.body !== 'string' || Buffer.byteLength(review.body, 'utf8') > 65_536
      || review.commit !== null && !sha.test(review.commit)) return unavailable();
    reviewIds.add(review.id);
    const actorName = `${review.actorLogin.toLowerCase()}:${review.actorType}`;
    if (actors.has(review.actorId) && actors.get(review.actorId) !== actorName) return unavailable();
    actors.set(review.actorId, actorName);
    if (review.state === 'PENDING') continue;
    if (review.submittedAt === null || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(review.submittedAt)
      || !Number.isFinite(Date.parse(review.submittedAt)) || new Date(review.submittedAt).toISOString()
        !== review.submittedAt.replace(/(?:\.(\d{1,3}))?Z$/u, (_match, fraction: string | undefined) => `.${(fraction ?? '').padEnd(3, '0')}Z`)) return unavailable();
    if (review.state === 'COMMENTED') continue;
    const prior = decisions.get(review.actorId);
    if (!prior || Date.parse(review.submittedAt) > Date.parse(prior.submittedAt!)
      || Date.parse(review.submittedAt) === Date.parse(prior.submittedAt!) && review.id > prior.id) decisions.set(review.actorId, review);
  }
  const approvals: { reviewId: number; actorId: number; actorLogin: string }[] = [];
  const stable: unknown[] = [];
  for (const review of [...decisions.values()].sort((a, b) => a.actorId - b.actorId)) {
    if (review.actorType !== 'User' || review.actorId === authority.authorId || authority.preparingActorIds.includes(review.actorId)) continue;
    const actor = reviewers.get(review.actorId);
    if (!actor || actor.login.toLowerCase() !== review.actorLogin.toLowerCase() || actor.permission === 'unavailable') return unavailable();
    const attestationSha256 = review.state === 'APPROVED' && review.commit === locator.head
      ? approvedStatement(review.body, document, locator.documentSha256, review.actorId) : undefined;
    stable.push({ reviewId: review.id, actorId: actor.id, actorLogin: actor.login.toLowerCase(), permission: actor.permission,
      state: review.state, commit: review.commit, submittedAt: review.submittedAt, attestationSha256: attestationSha256 ?? null });
    if (!humanActors.has(review.actorId) || actor.permission !== 'admin' && actor.permission !== 'write') continue;
    if (review.state === 'CHANGES_REQUESTED') throw new SetupPublisherInventoryError('changes-requested');
    if (attestationSha256 !== undefined) {
      approvals.push({ reviewId: review.id, actorId: actor.id, actorLogin: actor.login });
    }
  }
  if (!approvals.length) throw new SetupPublisherInventoryError('review-required');
  return Object.freeze({ approvals: Object.freeze(approvals.map(a => Object.freeze(a))), decisionsSha256: publisherInventorySha256({
    authorId: authority.authorId, preparingActorIds: [...authority.preparingActorIds].sort((a, b) => a - b),
    humanReviewPolicy, decisions: stable }) });
}
