import { createHash } from 'node:crypto';
import type { SetupPublisherInventoryDocument, SetupPublisherInventoryReviewAuthority, SetupPublisherInventoryReviewFact,
  SetupPublisherInventoryReviewRecord } from '../../../domain/setup_publisher_inventory_review';
import { SetupPublisherInventoryError } from '../../../domain/setup_publisher_inventory_review';
import { advanceSetupPublisherInventoryWork, assertSetupPublisherInventoryBindings, canonicalPublisherInventoryJson, decideSetupPublisherInventoryReview,
  parseSetupPublisherHumanReviewPolicy, parseSetupPublisherInventoryDocument, parseSetupPublisherInventoryLocator, publisherInventoryActorLogin, publisherInventoryConditionReferences, publisherInventoryContractSha256,
  publisherInventorySha256, publisherInventoryWorkflowSetSha256, setupPublisherInventoryFactForPlan } from '../setup_publisher_inventory_review_policy';
import { parseSetupPublisherProposal } from '../setup_publisher_installation_policy';
import { planSetupPublisherInstallation } from '../setup_publisher_plan_policy';
import { setupPublisherFixture } from './fixtures/setup_publisher_fixture';

type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] : T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
const copy = <T>(value: T): Mutable<T> => JSON.parse(JSON.stringify(value)) as Mutable<T>;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

describe('publisher inventory condition dependencies without execution', () => {
  it.each([
    { source: undefined, references: [] }, { source: null, references: [] }, { source: true, references: [] },
    { source: 0, references: [] }, { source: -1.5, references: [] },
    { source: "  ${{ ENV.Mode == 'it''s ( ! || secrets.PAT' }}  ", references: [{ context: 'env', name: 'Mode' }] },
    { source: "inputs['pull-number'] > 0", references: [{ context: 'inputs', name: 'pull-number' }] },
    { source: "vars.MODE == '' || vars.MODE == 'publish'", references: [{ context: 'vars', name: 'MODE' }] },
    { source: 'toJSON(vars)', references: [{ context: 'vars' }] },
    { source: "github.repository != ''", references: [{ context: 'github', name: 'repository' }] },
    { source: "!false && (null == null || -1.2e-3 < 0xF) && 1 <= 2 && 3 >= 2 && 3 > 2 && 1 != 2", references: [] },
    { source: "contains('(', '!') || startsWith('abc', 'a') || endsWith('abc', 'c')", references: [] },
    { source: "format('{0}', env.MODE)", references: [{ context: 'env', name: 'MODE' }] },
    { source: "join(fromJSON('[1,2]')) == '1,2'", references: [] },
    { source: "join(fromJSON('[1,2]'), ',') == '1,2'", references: [] },
    { source: 'always() && success() || failure() || cancelled()', references: [] },
    { source: "fromJSON(inputs.json).items[env.KEY] != ''", references: [{ context: 'inputs', name: 'json' }, { context: 'env', name: 'KEY' }] },
    { source: "(fromJSON('{}'))['key'] == null", references: [] },
    { source: "'(' == '(' && '!' == '!' && '||' == '||'", references: [] },
    { source: 'TrUe && FALSE == false', references: [] },
  ])('publisher-inventory-C30: closed condition dependencies: $source', ({ source, references }) => {
    const result = publisherInventoryConditionReferences(source);
    expect(result).toEqual(references);
    if (references.length) { expect(Object.isFrozen(result)).toBe(true); expect(Object.isFrozen(result[0])).toBe(true); }
  });
  it.each([
    '', '${{ true', '${{ true }} trailing', '"double quoted"', "'unterminated", 'env.', 'env[1]', 'env["MODE"]',
    'env.MODE.other', "env.MODE['other']", 'env', 'inputs', 'github', 'secrets.PAT', 'needs.writer.outputs.mode',
    "hashFiles('**/*')", 'unknown()', 'success(1)', 'contains(1)', 'contains(1,2,3)', 'format()',
    'true false', 'true + false', ')', '(true', 'env[\'MODE\'', 'fromJSON(\'{}\').', 'fromJSON(\'{}\')[0',
    'join(,)', 'always(1,)', '1.2.3', 'true &&', 'fromJSON',
    '!'.repeat(66) + 'true', '('.repeat(66) + 'true' + ')'.repeat(66), Array(5002).fill('true').join(' || '),
    {}, [], Number.NaN, Number.POSITIVE_INFINITY,
  ])('publisher-inventory-C30: unresolved condition cannot gain review authority: %p', source => {
    expect(() => publisherInventoryConditionReferences(source)).toThrow('unresolved-closure');
  });
});

/** Pure-policy fixture only; authenticated provider/composition coverage is separate. */
function fixture() {
  const f = setupPublisherFixture();
  const content = 'name: CI\non: push\njobs:\n  inspect:\n    steps:\n      - run: printf ok\n';
  const file = { path: '.github/workflows/ci.yml', mode: '100644' as const,
    blob: createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex'), contentSha256: hash(content) };
  f.inspection.installation.workflows = [{ path: file.path, mode: file.mode, content }];
  const publisher = { repositoryId: f.inspection.source.repositoryId, commit: f.proposal.source.commit,
    workflowSha256: f.proposal.source.workflowSha256, actionManifestSha256: f.proposal.source.actionManifestSha256,
    actionBundleSha256: f.proposal.source.actionBundleSha256 };
  const document: Mutable<SetupPublisherInventoryDocument> = { schemaVersion: 1, kind: 'bugbot-publisher-producer-inventory-review',
    destination: { ...f.proposal.destination, tree: '5'.repeat(40) },
    publisher: { ...publisher, contractSha256: publisherInventoryContractSha256(publisher) },
    workflowSetSha256: publisherInventoryWorkflowSetSha256([file]),
    workflows: [{ ...file, entryUnits: ['workflow-ci'], disposition: 'non-producer' }],
    units: [{ ...file, id: 'shell-ci', kind: 'shell-program', repositoryId: 42, repository: 'owner/project',
      commit: f.proposal.destination.head, tree: '5'.repeat(40), behavior: 'Literal output; no status-card writes.' },
    { ...file, id: 'workflow-ci', kind: 'workflow', repositoryId: 42, repository: 'owner/project',
      commit: f.proposal.destination.head, tree: '5'.repeat(40), behavior: 'One source-bound literal shell step.' }],
    edges: [{ from: 'workflow-ci', to: 'shell-ci', role: 'run:inspect:1' }], inputs: [] };
  const locator = { pullRequest: 81, head: '6'.repeat(40), documentSha256: publisherInventorySha256(document) };
  const statement = { kind: 'bugbot-publisher-inventory-review', decision: 'compatible', documentSha256: locator.documentSha256,
    destinationRepositoryId: 42, destinationHead: document.destination.head, publisherContractSha256: document.publisher.contractSha256,
    reviewerActorId: 17, reviewerAttestation: 'independent-human-personal-review' };
  const review: Mutable<SetupPublisherInventoryReviewRecord> = { id: 101, actorId: 17, actorLogin: 'reviewer', actorType: 'User',
    state: 'APPROVED', submittedAt: '2026-11-28T00:00:00Z', commit: locator.head,
    body: '<!-- copilot:publisher-inventory-review:v2 -->\n' + JSON.stringify(statement)
      + '\n<!-- /copilot:publisher-inventory-review:v2 -->' };
  const authority: Mutable<SetupPublisherInventoryReviewAuthority> = { authorId: 9, preparingActorIds: [9], complete: true,
    reviews: [review], reviewers: [{ id: 17, login: 'reviewer', permission: 'write' }],
    humanReviewPolicy: { repositoryId: document.destination.repositoryId, commit: document.destination.head,
      contentSha256: publisherInventorySha256({ schemaVersion: 1, kind: 'bugbot-publisher-human-reviewer-policy', humanReviewerActorIds: [17, 18] }),
      policy: { schemaVersion: 1, kind: 'bugbot-publisher-human-reviewer-policy', humanReviewerActorIds: [17, 18] } } };
  const fact: Mutable<SetupPublisherInventoryReviewFact> = { ...locator, base: '7'.repeat(40),
    workflowSetSha256: document.workflowSetSha256, closureSha256: publisherInventorySha256({ units: document.units, edges: document.edges, inputs: document.inputs }),
    contractSha256: document.publisher.contractSha256, ...copy(decideSetupPublisherInventoryReview(document, locator, authority)),
    workflows: document.workflows.map(w => ({ path: w.path, disposition: w.disposition })) };
  return { ...f, document, locator, statement, review, authority, fact, file,
    version2: { ...f.proposal, schemaVersion: 2 as const, inventoryReview: locator } };
}

describe('publisher inventory closed input and binding', () => {
  it.each(['distinct exact paths', 'reversed order', 'exact duplicate', 'changed observed spelling'])(
    'publisher-inventory-C08: review-2eb Git workflow identity, %s', fault => {
      const f = fixture(), upper = '.github/workflows/CI.yml';
      f.document.workflows.unshift({ ...f.document.workflows[0], path: upper, entryUnits: ['workflow-upper'] });
      f.document.units.push(...f.document.units.map(unit => ({ ...unit, id: unit.id.replace('-ci', '-upper'), path: upper })));
      f.document.units.sort((a, b) => a.id < b.id ? -1 : 1);
      f.document.edges.push({ from: 'workflow-upper', to: 'shell-upper', role: 'run:inspect:1' });
      const observed = f.document.workflows.map(({ path, mode, blob, contentSha256 }) => ({ path, mode, blob, contentSha256 }));
      f.document.workflowSetSha256 = publisherInventoryWorkflowSetSha256(observed);
      if (fault === 'reversed order') f.document.workflows.reverse();
      if (fault === 'exact duplicate') f.document.workflows[0].path = f.document.workflows[1].path;
      if (fault === 'reversed order' || fault === 'exact duplicate') {
        expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document))).toThrow('invalid-document');
        return;
      }
      const parsed = parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document));
      expect(parsed.workflows.map(w => w.path)).toEqual([upper, f.file.path]);
      if (fault === 'changed observed spelling') observed[0].path = '.github/workflows/Ci.yml';
      const verify = () => assertSetupPublisherInventoryBindings(parsed,
        { destination: parsed.destination, publisher: parsed.publisher, workflows: observed });
      if (fault === 'changed observed spelling') expect(verify).toThrow('binding-mismatch');
      else expect(verify).not.toThrow();
    });
  it.each(['', 'build_linux', '_build', `${'a'.repeat(32)}:_build`, `${'a'.repeat(32)}:`])(
    'publisher-inventory-C03: preserves valid workflow and routed job scope: %s', job => {
      const f = fixture(); f.document.inputs.push({ id: 'input-scope', workflow: f.file.path, job, step: 0,
        input: 'env:MODE', origin: 'literal', sourceFingerprint: 'a'.repeat(64) });
      expect(parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document)).inputs[0].job).toBe(job);
    });
  it.each(['1build', 'build.invalid', 'bad:scope', 'x'.repeat(129)])(
    'publisher-inventory-C03: unsupported job scopes do not acquire an input binding: %s', job => {
      const f = fixture(); f.document.inputs.push({ id: 'input-scope', workflow: f.file.path, job, step: 0,
        input: 'env:MODE', origin: 'literal', sourceFingerprint: 'a'.repeat(64) });
      expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document))).toThrow('invalid-document');
    });
  it.each(['', `${'a'.repeat(32)}:`])('publisher-inventory-C03: workflow scope cannot pretend to be a step: %s', job => {
    const f = fixture(); f.document.inputs.push({ id: 'input-scope', workflow: f.file.path, job, step: 1,
      input: 'env:MODE', origin: 'literal', sourceFingerprint: 'a'.repeat(64) });
    expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document))).toThrow('invalid-document');
  });
  it('publisher-inventory-C19: preparation identity changes the decision digest independently of set order', () => {
    const f = fixture(), first = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    f.authority.preparingActorIds.push(19);
    const changed = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    expect(changed.approvals).toEqual(first.approvals); expect(changed.decisionsSha256).not.toBe(first.decisionsSha256);
    f.authority.preparingActorIds.reverse();
    expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority).decisionsSha256).toBe(changed.decisionsSha256);
  });
  it('publisher-inventory-C01: admits a valid locator but requires independent facts before a version2 preview', () => {
    const f = fixture();
    const proposal = parseSetupPublisherProposal(f.version2);
    expect(proposal.schemaVersion).toBe(2); expect(proposal.installationAuthorized).toBe(false);
    expect(parseSetupPublisherInventoryLocator(f.locator)).toEqual(f.locator);
    const parsed = parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(f.document));
    expect(parsed).toEqual(f.document); expect(Object.isFrozen(parsed.units[0])).toBe(true);
    expect(() => planSetupPublisherInstallation(proposal, f.inspection, '12345678-1234-4234-8234-123456789abc'))
      .toThrow('review-required');
    f.inspection.installation.inventoryReview = f.fact;
    const plan = planSetupPublisherInstallation(proposal, f.inspection, '12345678-1234-4234-8234-123456789abc');
    expect(plan.status).toBe('review'); expect(plan.files).toHaveLength(2);
    expect(plan.inventoryReview).toEqual(f.fact); expect(Object.isFrozen(plan.inventoryReview!.approvals)).toBe(true);
    expect(plan.nativeVerification).toBe('pending');
  });
  it('publisher-inventory-C02: preserves version1 input and rejects an attempted review-authority extension', () => {
    const f = fixture();
    expect(parseSetupPublisherProposal(f.proposal)).toEqual(f.proposal);
    expect(() => parseSetupPublisherProposal({ ...f.proposal, inventoryReview: f.locator })).toThrow('invalid or unsupported');
    expect(() => parseSetupPublisherProposal({ ...f.proposal, schemaVersion: 2 })).toThrow('invalid or unsupported');
  });
  it('publisher-inventory-C03: rejects missing or invalid closed locator fields before inspection', () => {
    const f = fixture();
    for (const key of ['pullRequest', 'head', 'documentSha256']) {
      const value = { ...f.locator } as Record<string, unknown>; delete value[key];
      expect(() => parseSetupPublisherInventoryLocator(value)).toThrow(SetupPublisherInventoryError);
      expect(() => parseSetupPublisherProposal({ ...f.version2, inventoryReview: value })).toThrow('invalid or unsupported');
    }
    for (const value of [null, [], false, { ...f.locator, pullRequest: 0 }, { ...f.locator, head: '../ref' },
      { ...f.locator, documentSha256: 'bad' }, { ...f.locator, approved: true }]) {
      expect(() => parseSetupPublisherInventoryLocator(value)).toThrow(SetupPublisherInventoryError);
    }
  });
  it('publisher-inventory-C04: rejects future versions, extra fields and malformed nested document records', () => {
    const f = fixture();
    const mutations: ((d: Mutable<SetupPublisherInventoryDocument>) => void)[] = [
      d => Object.assign(d, { schemaVersion: 2 }), d => Object.assign(d, { kind: 'another-purpose' }),
      d => Object.assign(d, { approval: true }), d => Object.assign(d.destination, { actorId: 17 }),
      d => Object.assign(d.destination, { defaultBranch: '../outside' }), d => Object.assign(d.destination, { repositoryId: 0 }),
      d => Object.assign(d.destination, { defaultBranch: 'main\u200d' }),
      d => Object.assign(d.workflows[0], { path: '.github/workflows/ci\u202e.yml' }),
      d => Object.assign(d.destination, { repository: 'foreign' }), d => Object.assign(d.destination, { head: 'bad' }),
      d => Object.assign(d.destination, { tree: 'bad' }), d => Object.assign(d.publisher, { extra: true }),
      d => Object.assign(d.publisher, { commit: 'bad' }), d => Object.assign(d.publisher, { repositoryId: 0 }),
      d => Object.assign(d.publisher, { contractSha256: 'bad' }), d => Object.assign(d, { workflowSetSha256: 'bad' }),
      d => Object.assign(d.workflows[0], { disposition: { toString: 'non-producer' } }),
      d => Object.assign(d.units[0], { kind: 'future' }), d => Object.assign(d.units[0], { id: '' }),
      d => Object.assign(d.units[0], { behavior: '' }), d => Object.assign(d.units[0], { repository: 'foreign' }),
      d => Object.assign(d.units[0], { tree: 'bad' }), d => Object.assign(d.units[0], { commit: 'bad' }),
      d => Object.assign(d.edges[0], { role: '' }), d => Object.assign(d.edges[0], { extra: true }),
    ];
    for (const mutate of mutations) { const d = copy(f.document); mutate(d); expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow(SetupPublisherInventoryError); }
    for (const value of ['', '{', 'null', '[]', canonicalPublisherInventoryJson({})]) expect(() => parseSetupPublisherInventoryDocument(value)).toThrow(SetupPublisherInventoryError);
    expect(() => parseSetupPublisherProposal({ ...f.version2, schemaVersion: 3 })).toThrow('invalid or unsupported');
  });
  it('publisher-inventory-C05: rejects duplicate JSON keys, noncanonical bytes, unsafe numbers and Unicode repair', () => {
    const f = fixture(), source = canonicalPublisherInventoryJson(f.document);
    expect(() => parseSetupPublisherInventoryDocument(source.replace('"schemaVersion": 1', '"schemaVersion": 1, "schemaVersion": 1'))).toThrow();
    for (const value of [source.trim(), JSON.stringify(f.document), '\ufeff' + source, source + '\n']) {
      expect(() => parseSetupPublisherInventoryDocument(value)).toThrow(SetupPublisherInventoryError);
    }
    for (const value of [NaN, Infinity, 1.1, Number.MAX_SAFE_INTEGER + 1, undefined, BigInt(1), new Date(), '\ud800', '\udc00']) {
      expect(() => canonicalPublisherInventoryJson({ value })).toThrow(SetupPublisherInventoryError);
    }
    const a = canonicalPublisherInventoryJson({ z: null, a: [true, false, 0, 'valid😀'] });
    expect(a).toBe('{\n  "a": [\n    true,\n    false,\n    0,\n    "valid😀"\n  ],\n  "z": null\n}\n');
    expect(() => canonicalPublisherInventoryJson({ ['\ud800']: 'bad' })).toThrow();
    const d = copy(f.document); d.units[0].behavior = '\ud800';
    expect(() => parseSetupPublisherInventoryDocument(JSON.stringify(d))).toThrow();
    const scalar = copy(f.document), workflowPath = '.github/workflows/ci\u200d.yml';
    scalar.units[0].behavior = 'Reviewed source \u200d remains distinct.';
    scalar.workflows[0].path = workflowPath;
    for (const unit of scalar.units) unit.path = workflowPath;
    scalar.workflowSetSha256 = publisherInventoryWorkflowSetSha256([{ ...f.file, path: workflowPath }]);
    const parsed = parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(scalar));
    expect(parsed.units[0].behavior).toBe(scalar.units[0].behavior);
    expect(parsed.workflows[0].path).toBe(workflowPath);
  });
  it('publisher-inventory-C06: rejects complete over-limit inputs rather than clipping their records', () => {
    const f = fixture();
    expect(() => parseSetupPublisherInventoryDocument(' '.repeat(1_048_577))).toThrow();
    const d = copy(f.document); d.units[0].behavior = 'x'.repeat(2048);
    expect(parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d)).units[0].behavior).toHaveLength(2048);
    d.units[0].behavior += 'x'; expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow();
    let deep: unknown = 0; for (let i = 0; i < 17; i++) deep = [deep];
    expect(() => canonicalPublisherInventoryJson(deep)).toThrow();
  });
  it.each([['workflows', 128], ['units', 2048], ['edges', 8192], ['inputs', 1024]] as const)(
    'publisher-inventory-C06: review-b0 valid unique %s records isolate their collection cap', (key, maximum) => {
      const make = (count: number) => {
        const d = copy(fixture().document), first = { ...d.units[0], id: 'u', path: 'x', repository: 'a/b', behavior: 'b' };
        d.units = [first]; d.edges = []; d.workflows[0].entryUnits = ['u'];
        if (key === 'workflows') d.workflows = Array.from({ length: count }, (_, n) => ({ ...d.workflows[0],
          path: `.github/workflows/w${String(n).padStart(4, '0')}.yml` }));
        if (key === 'units') { d.units = Array.from({ length: count }, (_, n) => ({ ...first, id: `u${String(n).padStart(4, '0')}` }));
          d.workflows[0].entryUnits = [d.units[0].id]; }
        if (key === 'edges') d.edges = Array.from({ length: count }, (_, n) => ({ from: 'u', to: 'u', role: `r${String(n).padStart(4, '0')}` }));
        if (key === 'inputs') d.inputs = Array.from({ length: count }, (_, n) => ({ id: `i${String(n).padStart(4, '0')}`,
          workflow: d.workflows[0].path, job: '', step: 0, input: `i${String(n).padStart(4, '0')}`, origin: 'literal', sourceFingerprint: '0'.repeat(64) }));
        return canonicalPublisherInventoryJson(d);
      };
      const boundary = make(maximum), over = make(maximum + 1);
      expect(Buffer.byteLength(over)).toBeLessThanOrEqual(1_048_576);
      expect(parseSetupPublisherInventoryDocument(boundary)[key]).toHaveLength(maximum);
      expect(() => parseSetupPublisherInventoryDocument(over)).toThrow(SetupPublisherInventoryError);
    });
  it('publisher-inventory-C07: rejects destination, source and contract drift despite internally matching hashes', () => {
    const f = fixture(), observed = { destination: f.document.destination, publisher: f.document.publisher, workflows: [f.file] };
    expect(() => assertSetupPublisherInventoryBindings(f.document, observed)).not.toThrow();
    for (const changed of [ { ...observed, destination: { ...observed.destination, repositoryId: 43 } },
      { ...observed, publisher: { ...observed.publisher, commit: '9'.repeat(40) } },
      { ...observed, publisher: { ...observed.publisher, contractSha256: '0'.repeat(64) } }, { ...observed, workflows: [] } ]) {
      expect(() => assertSetupPublisherInventoryBindings(f.document, changed)).toThrow('binding-mismatch');
    }
    const d = copy(f.document); d.workflows[0].contentSha256 = '0'.repeat(64);
    expect(() => assertSetupPublisherInventoryBindings(d, observed)).toThrow('binding-mismatch');
    expect(() => decideSetupPublisherInventoryReview(d, f.locator, f.authority)).toThrow('binding-mismatch');
  });
  it('publisher-inventory-C08: rejects unsafe paths, exact duplicates, nonregular modes and invalid Git blob identities', () => {
    const f = fixture();
    for (const value of ['../outside.yml', '.github/workflows/../outside.yml', '/absolute.yml', '.github\\workflows\\ci.yml',
      '.github/workflows/nested/ci.yml', '.github/workflows/.git/ci.yml', '.github/workflows/ci\0.yml']) {
      const d = copy(f.document); d.workflows[0].path = value;
      expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow();
    }
    for (const value of ['120000', '040000', 100644, null]) {
      const d = copy(f.document); Object.assign(d.units[0], { mode: value });
      expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow();
    }
    const duplicate = copy(f.document); duplicate.workflows.unshift({ ...duplicate.workflows[0] });
    expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(duplicate))).toThrow();
    const bad = copy(f.document); bad.units[0].blob = 'bad'; expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(bad))).toThrow();
  });
  it('publisher-inventory-C09: rejects duplicate graph/input identities and dangling entrypoints or dependency edges', () => {
    const f = fixture();
    const mutations: ((d: Mutable<SetupPublisherInventoryDocument>) => void)[] = [
      d => d.units.push(copy(d.units[0])), d => d.units.reverse(), d => d.edges.push(copy(d.edges[0])),
      d => { d.edges[0].to = 'unread-program'; }, d => { d.workflows[0].entryUnits = []; },
      d => { d.workflows[0].entryUnits = ['missing']; }, d => { d.workflows[0].entryUnits = ['workflow-ci', 'workflow-ci']; },
    ];
    for (const mutate of mutations) { const d = copy(f.document); mutate(d); expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow(); }
    const input = { id: 'input-a', workflow: f.file.path, job: 'inspect', step: 1, input: 'env:MODE', origin: 'literal' as const, sourceFingerprint: '0'.repeat(64) };
    const valid = copy(f.document); valid.inputs = [input]; expect(parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(valid)).inputs).toHaveLength(1);
    valid.inputs.push({ ...input, id: 'input-b' }); expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(valid))).toThrow();
    for (const bad of [{ ...input, workflow: '.github/workflows/missing.yml' }, { ...input, step: -1 }, { ...input, job: '', step: 1 },
      { ...input, sourceFingerprint: 'bad' }, { ...input, input: '' }, { ...input, origin: 'secret-value' }]) {
      const d = copy(f.document); Object.assign(d, { inputs: [bad] }); expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow();
    }
  });
  it('publisher-inventory-C10: rejects other-purpose documents and approvals instead of reusing their identity', () => {
    const f = fixture(), d = copy(f.document); Object.assign(d, { kind: 'setup-installation-receipt' });
    expect(() => parseSetupPublisherInventoryDocument(canonicalPublisherInventoryJson(d))).toThrow();
    f.review.body = f.review.body.replace('bugbot-publisher-inventory-review', 'ordinary-source-review');
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
  });
});

describe('publisher inventory independent current review authority', () => {
  it.each([
    ['User', 'reviewer', true], ['Bot', 'owned-automation[bot]', true], ['User', 'owned-automation[bot]', false],
    ['Bot', 'unsafe/name', false], ['Future', 'reviewer', false], ['Bot', null, false],
  ] as const)('publisher-inventory-C12: validates the account type and login namespace: %s %s', (type, value, valid) => {
    expect(publisherInventoryActorLogin(type, value)).toBe(valid);
  });
  it('rejects corrupted, duplicate or contradictory read-port facts at the immutable planning boundary', () => {
    const f = fixture(), files = f.inspection.installation.workflows;
    for (const mutate of [
      (fact: Mutable<SetupPublisherInventoryReviewFact>) => fact.approvals.push({ ...fact.approvals[0], actorId: 18, actorLogin: 'second' }),
      (fact: Mutable<SetupPublisherInventoryReviewFact>) => fact.approvals.push({ ...fact.approvals[0], reviewId: 102 }),
      (fact: Mutable<SetupPublisherInventoryReviewFact>) => fact.approvals.push({ ...fact.approvals[0], reviewId: 102, actorId: 18, actorLogin: 'REVIEWER' }),
    ]) {
      const fact = copy(f.fact); mutate(fact);
      expect(() => setupPublisherInventoryFactForPlan(f.locator, fact, files)).toThrow('review-required');
    }
    for (const changed of [{ path: '../foreign.yml' }, { mode: '120000' }, { content: null }]) {
      expect(() => setupPublisherInventoryFactForPlan(f.locator, f.fact,
        [{ ...files[0], ...changed }] as typeof files)).toThrow('invalid-document');
    }
    expect(() => setupPublisherInventoryFactForPlan(f.locator, f.fact, [{ ...files[0], content: files[0].content + '# drift\n' }]))
      .toThrow('binding-mismatch');
    for (const changed of [{ path: '.github/workflows/other.yml' }, { disposition: 'unsupported' }, { extra: true }]) {
      const fact = copy(f.fact); Object.assign(fact.workflows[0], changed);
      expect(() => setupPublisherInventoryFactForPlan(f.locator, fact, files)).toThrow('invalid-document');
    }
    for (const disposition of ['incompatible', 'unresolved'] as const) {
      const fact = copy(f.fact); fact.workflows[0].disposition = disposition;
      expect(() => setupPublisherInventoryFactForPlan(f.locator, fact, files))
        .toThrow(disposition === 'incompatible' ? 'incompatible-producer' : 'unresolved-closure');
    }
  });
  it('publisher-inventory-C11: accepts only the exact current purpose statement and returns immutable stable facts', () => {
    const f = fixture(), result = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    expect(result.approvals).toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
    expect(Object.isFrozen(result.approvals[0])).toBe(true); expect(result.decisionsSha256).toMatch(/^[a-f0-9]{64}$/u);
    f.review.submittedAt = '2026-11-28T00:00:00.1Z';
    expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority).approvals).toHaveLength(1);
  });
  it('publisher-inventory-C12: generic, malformed, duplicated or mismatching review statements confer no authority', () => {
    const f = fixture(), original = f.review.body;
    const bad = ['', 'Approved', original + original, original.replace('compatible', 'incompatible'),
      original.replace('"decision":"compatible"', '"decision":"wrong","decision":"compatible"'),
      original.replace('"decision":"compatible"', '"unknown":"value","decision":"compatible"'),
      original.replace(JSON.stringify(f.statement), '{broken'), original.replace(f.locator.documentSha256, '0'.repeat(64)),
      original.replace(JSON.stringify(f.statement), JSON.stringify(f.statement).slice(0, -1)),
      original.replace('<!-- /copilot:publisher-inventory-review:v2 -->', ''),
      '<!-- /copilot:publisher-inventory-review:v2 -->' + original.split('<!-- /copilot:publisher-inventory-review:v2 -->')[0]];
    for (const body of bad) { f.review.body = body; expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required'); }
  });
  it('publisher-inventory-C14: approval of a different evidence head is not the current approval', () => {
    const f = fixture(); f.review.commit = '0'.repeat(40);
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
  });
  it('publisher-inventory-C15: a provider Bot cannot supply independent maintainer approval', () => {
    const f = fixture(); f.review.actorType = 'Bot';
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
  });
  it('publisher-inventory-C16: evidence authors and identified preparing actors cannot review their own evidence', () => {
    const f = fixture(); f.authority.authorId = 17;
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
    f.authority.authorId = 9; f.authority.preparingActorIds.push(17);
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
  });
  it('publisher-inventory-C17: known read-only roles cannot approve and missing permission facts stay unresolved', () => {
    const f = fixture();
    for (const permission of ['read', 'none'] as const) { f.authority.reviewers[0].permission = permission; expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required'); }
    f.authority.reviewers[0].permission = 'unavailable';
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-unavailable');
    f.authority.reviewers = []; expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-unavailable');
  });
  it('publisher-inventory-C18: mismatching identity, incomplete or malformed provider observations remain unverified', () => {
    const f = fixture(); f.authority.reviewers[0].login = 'other-reviewer';
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-unavailable');
    const mutations: ((a: Mutable<SetupPublisherInventoryReviewAuthority>) => void)[] = [
      a => { a.complete = false; }, a => { a.authorId = 0; }, a => { a.preparingActorIds = [0]; }, a => { a.preparingActorIds = [9, 9]; },
      a => a.reviewers.push(copy(a.reviewers[0])), a => { a.reviews[0].actorLogin = ''; },
      a => { a.reviews[0].submittedAt = '2026-02-31T00:00:00Z'; }, a => { a.reviews[0].submittedAt = null; },
      a => { a.reviews[0].commit = 'bad'; }, a => { a.reviews[0].body = 'x'.repeat(65_537); },
      a => a.reviews.push(copy(a.reviews[0])),
      a => a.reviews.push({ ...a.reviews[0], id: 102, actorLogin: 'different' }),
    ];
    for (const mutate of mutations) { const good = fixture(), a = copy(good.authority); mutate(a); expect(() => decideSetupPublisherInventoryReview(good.document, good.locator, a)).toThrow('review-unavailable'); }
  });
  it('publisher-inventory-C20: dismissing the latest decision never revives an older approval', () => {
    const f = fixture(); f.authority.reviews.push({ ...f.review, id: 102, state: 'DISMISSED', submittedAt: '2026-11-28T00:01:00Z' });
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
  });
  it('publisher-inventory-C21: a later generic approval supersedes purpose approval while comments and pending reviews do not', () => {
    const f = fixture(), original = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    f.authority.reviews.push({ ...f.review, id: 102, state: 'COMMENTED', body: 'Thanks', submittedAt: '2026-11-28T00:01:00Z' },
      { ...f.review, id: 103, state: 'PENDING', submittedAt: null });
    expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toEqual(original);
    f.authority.reviews.push({ ...f.review, id: 104, state: 'APPROVED', body: 'Looks good', submittedAt: '2026-11-28T00:02:00Z' });
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-required');
    const tied = fixture();
    // Provider order is not decision order: numeric IDs break equal-time ties,
    // and an older record arriving last cannot revive the former approval.
    tied.authority.reviews.unshift({ ...tied.review, id: 102, body: 'Generic later decision' });
    expect(() => decideSetupPublisherInventoryReview(tied.document, tied.locator, tied.authority)).toThrow('review-required');
    tied.authority.reviews.push({ ...tied.review, id: 103 });
    expect(decideSetupPublisherInventoryReview(tied.document, tied.locator, tied.authority).approvals[0].reviewId).toBe(103);
    tied.authority.reviews.push({ ...tied.review, id: 104, submittedAt: '2026-11-27T23:59:59Z' });
    expect(decideSetupPublisherInventoryReview(tied.document, tied.locator, tied.authority).approvals[0].reviewId).toBe(103);
  });
  it('publisher-inventory-C22: qualified changes-requested decisions block until superseded or dismissed', () => {
    const f = fixture(); f.authority.reviewers.push({ id: 18, login: 'second-reviewer', permission: 'admin' });
    const block = { ...f.review, id: 102, actorId: 18, actorLogin: 'second-reviewer', state: 'CHANGES_REQUESTED' as const,
      commit: '0'.repeat(40), submittedAt: '2026-11-28T00:01:00Z' };
    f.authority.reviews.unshift(block);
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('changes-requested');
    f.authority.reviews.push({ ...block, id: 103, state: 'DISMISSED', submittedAt: '2026-11-28T00:02:00Z' });
    expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority).approvals).toHaveLength(1);
    // The second reviewer must attest under their own immutable actor identity.
    f.authority.reviews.push({ ...f.review, id: 104, actorId: 18, actorLogin: 'second-reviewer', submittedAt: '2026-11-28T00:03:00Z',
      body: '<!-- copilot:publisher-inventory-review:v2 -->\n' + JSON.stringify({ ...f.statement, reviewerActorId: 18 })
        + '\n<!-- /copilot:publisher-inventory-review:v2 -->' });
    const personal = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    expect(personal.approvals).toHaveLength(2);
    // Editing a statement in place must invalidate exact approval even when
    // another independent approval keeps the inventory review available.
    const latest = f.authority.reviews[f.authority.reviews.length - 1], originalBody = latest.body;
    latest.body = originalBody.replace('independent-human-personal-review', 'service-account');
    const edited = decideSetupPublisherInventoryReview(f.document, f.locator, f.authority);
    expect(edited.approvals).toHaveLength(1);
    expect(edited.decisionsSha256).not.toBe(personal.decisionsSha256);
    latest.body = originalBody;
    expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toEqual(personal);
  });
});


describe('publisher inventory explicit personal review attestation', () => {
  it.each([
    { name: 'unattested independent service User remains ineligible', mode: 'legacy', allowed: false },
    { name: 'purpose-bound personal claim by its own independent actor', mode: 'manual', allowed: true },
    { name: 'a copied personal claim cannot authorize another actor', mode: 'copied', allowed: false },
    { name: 'an explicit service-account claim is not a personal review', mode: 'service', allowed: false },
    { name: 'a User without an explicit personal claim remains ineligible', mode: 'missing-claim', allowed: false },
    { name: 'a personal claim without its actor binding remains ineligible', mode: 'missing-actor', allowed: false },
    { name: 'a Bot cannot obtain authority by copying the personal protocol', mode: 'bot', allowed: false },
    { name: 'a preparer cannot obtain authority by asserting personal review', mode: 'preparer', allowed: false },
  ] as const)('publisher-inventory-C11: review-73c personal attestation, $name', row => {
    const { document, locator, authority: source } = fixture();
    const authority = copy(source), review = authority.reviews[0];
    if (row.mode === 'legacy' || row.mode === 'copied' || row.mode === 'service') {
      review.actorId = 18; review.actorLogin = 'release-service';
      authority.reviewers = [{ id: 18, login: 'release-service', permission: 'write' }];
    }
    if (row.mode === 'bot') { review.actorType = 'Bot'; review.actorLogin = 'reviewer[bot]'; authority.reviewers = []; }
    if (row.mode === 'preparer') authority.preparingActorIds.push(review.actorId);
    const statement: Record<string, unknown> = { kind: 'bugbot-publisher-inventory-review', decision: 'compatible',
      documentSha256: locator.documentSha256, destinationRepositoryId: document.destination.repositoryId,
      destinationHead: document.destination.head, publisherContractSha256: document.publisher.contractSha256 };
    if (row.mode !== 'legacy') {
      if (row.mode !== 'missing-claim') statement.reviewerAttestation = row.mode === 'service'
        ? 'service-account' : 'independent-human-personal-review';
      if (row.mode !== 'missing-actor') statement.reviewerActorId = row.mode === 'copied' ? 17 : review.actorId;
    }
    const version = row.mode === 'legacy' ? 1 : 2;
    review.body = `<!-- copilot:publisher-inventory-review:v${version} -->\n${JSON.stringify(statement)}\n`
      + `<!-- /copilot:publisher-inventory-review:v${version} -->`;
    if (row.allowed) expect(decideSetupPublisherInventoryReview(document, locator, authority).approvals)
      .toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
    else expect(() => decideSetupPublisherInventoryReview(document, locator, authority)).toThrow('review-required');
  });
});


// Expected bytes/digests were produced by the retained independent Python reference, not this policy.
it.each([
  {
    "name": "ascii member order",
    "value": {
      "z": true,
      "a": [
        null,
        false,
        0
      ]
    },
    "canonical": "{\n  \"a\": [\n    null,\n    false,\n    0\n  ],\n  \"z\": true\n}\n",
    "sha256": "ce632728207b07e44d9f6f946cd149fc68686cb9e4ce1862393d893ae317ca26"
  },
  {
    "name": "literal scalar UTF8",
    "value": {
      "value": "caf\u00e9\ud83d\ude00/\u2028\u2029"
    },
    "canonical": "{\n  \"value\": \"caf\u00e9\ud83d\ude00/\u2028\u2029\"\n}\n",
    "sha256": "8d0024d9be015ab66d41f1f02452669c8771218b043e1acfefc535606274f4f5"
  },
  {
    "name": "required JSON escapes",
    "value": {
      "value": "\b\f\n\r\t\"\\/\u0000\u001f"
    },
    "canonical": "{\n  \"value\": \"\\b\\f\\n\\r\\t\\\"\\\\/\\u0000\\u001f\"\n}\n",
    "sha256": "6eadab2ade3b3d8c2ef678966a0f91bf7ce27faf475c058bcd03f58c6ec6795e"
  },
  {
    "name": "safe integer rendering",
    "value": {
      "min": -9007199254740991,
      "max": 9007199254740991,
      "zero": -0.0
    },
    "canonical": "{\n  \"max\": 9007199254740991,\n  \"min\": -9007199254740991,\n  \"zero\": 0\n}\n",
    "sha256": "7d19a78832d3b5af79ae94c2d0b7e9911685f4d9a6192dd30e5f45fc2a00d992"
  },
  {
    "name": "UTF16 member order",
    "value": {
      "\ue000": "bmp",
      "\ud83d\ude00": "astral",
      "A": "ascii"
    },
    "canonical": "{\n  \"A\": \"ascii\",\n  \"\ud83d\ude00\": \"astral\",\n  \"\ue000\": \"bmp\"\n}\n",
    "sha256": "36550788157b4c6368cf4941a96f0bf73088674dc239d24925eb3bf19711796d"
  },
  {
    "name": "integer-index key boundary",
    "value": {
      "10": 10,
      "2": 2,
      "0": 0,
      "01": "text",
      "4294967294": 7,
      "4294967295": 8,
      "a": 1,
      "\u0661": "non-index"
    },
    "canonical": "{\n  \"0\": 0,\n  \"2\": 2,\n  \"10\": 10,\n  \"4294967294\": 7,\n  \"01\": \"text\",\n  \"4294967295\": 8,\n  \"a\": 1,\n  \"\u0661\": \"non-index\"\n}\n",
    "sha256": "03eb1cd959b5a0a080c770878a93a6c56c0d447825ed66014de215ddcf09a51a"
  },
  {
    "name": "no Unicode normalization",
    "value": {
      "composed": "\u00e9",
      "decomposed": "e\u0301"
    },
    "canonical": "{\n  \"composed\": \"\u00e9\",\n  \"decomposed\": \"e\u0301\"\n}\n",
    "sha256": "aa0a9ae44032cdd1c64f00d15b4269f1b3a4f0b35564f44826989e5d594c3ee0"
  },
  {
    "name": "arrays retain their supplied order",
    "value": [
      {
        "z": 1,
        "a": 2
      },
      [],
      {},
      [
        "z",
        "a"
      ]
    ],
    "canonical": "[\n  {\n    \"a\": 2,\n    \"z\": 1\n  },\n  [],\n  {},\n  [\n    \"z\",\n    \"a\"\n  ]\n]\n",
    "sha256": "2468fb2ea28eef23fef4ae8a329eeb9bdc90774241a1599e803decadddbf1c02"
  }
] as const)('publisher-inventory-C04: review-73c canonical encoding, $name', row => {
  const actual = canonicalPublisherInventoryJson(row.value);
  expect(actual).toBe(row.canonical);
  expect(hash(actual)).toBe(row.sha256);
});


it.each([
  { area: 'workflows', name: 'UTF16 path order', accepted: true },
  { area: 'workflows', name: 'code-point path order is not canonical', accepted: false },
  { area: 'edges', name: 'UTF16 tuple order', accepted: true },
  { area: 'edges', name: 'code-point tuple order is not canonical', accepted: false },
] as const)('publisher-inventory-C04: review-73c document ordering, $name', row => {
  // These are structural document-order controls; they do not assert executable closure or review authority.
  const document = copy(fixture().document);
  if (row.area === 'workflows') {
    const paths = ['.github/workflows/\ud83d\ude00.yml', '.github/workflows/\ue000.yml'];
    const workflow = document.workflows[0], source = document.units[0];
    document.workflows = paths.map((path, index) => ({ ...workflow, path, entryUnits: [`workflow-${index}`] }));
    document.units = [...paths.map((path, index) => ({ ...source, id: `shell-${index}`, kind: 'shell-program' as const, path })),
      ...paths.map((path, index) => ({ ...source, id: `workflow-${index}`, kind: 'workflow' as const, path }))];
    document.edges = paths.map((_path, index) => ({ from: `workflow-${index}`, to: `shell-${index}`, role: 'run:inspect:1' }));
    document.workflowSetSha256 = publisherInventoryWorkflowSetSha256(document.workflows);
    if (!row.accepted) document.workflows.reverse();
  } else {
    document.edges = ['role:\ud83d\ude00', 'role:\ue000'].map(role => ({ from: 'workflow-ci', to: 'shell-ci', role }));
    if (!row.accepted) document.edges.reverse();
  }
  const raw = canonicalPublisherInventoryJson(document);
  if (row.accepted) expect(parseSetupPublisherInventoryDocument(raw).kind).toBe(document.kind);
  else expect(() => parseSetupPublisherInventoryDocument(raw)).toThrow('invalid-document');
});


it.each(['listed', 'service-write', 'service-admin', 'missing', 'stale', 'foreign', 'wrong-digest', 'root-drift'] as const)(
  'publisher-inventory-C63: review-a37 trusted human eligibility, %s', mode => {
    const f = fixture(), authority = copy(f.authority);
    const policy = { schemaVersion: 1 as const, kind: 'bugbot-publisher-human-reviewer-policy' as const, humanReviewerActorIds: [17] };
    authority.humanReviewPolicy = { repositoryId: f.document.destination.repositoryId, commit: f.document.destination.head,
      contentSha256: publisherInventorySha256(policy), policy };
    if (mode.startsWith('service-')) {
      const review = authority.reviews[0]; review.actorId = 19; review.actorLogin = 'release-service';
      authority.reviewers = [{ id: 19, login: 'release-service', permission: mode === 'service-admin' ? 'admin' : 'write' }];
      review.body = '<!-- copilot:publisher-inventory-review:v2 -->\n' + JSON.stringify({ ...f.statement, reviewerActorId: 19 })
        + '\n<!-- /copilot:publisher-inventory-review:v2 -->';
    }
    if (mode === 'missing') authority.humanReviewPolicy = undefined;
    if (mode === 'stale') authority.humanReviewPolicy!.commit = '0'.repeat(40);
    if (mode === 'foreign') authority.humanReviewPolicy!.repositoryId = 84;
    if (mode === 'wrong-digest') authority.humanReviewPolicy!.contentSha256 = '0'.repeat(64);
    const decide = () => decideSetupPublisherInventoryReview(f.document, f.locator, authority);
    if (mode === 'listed') expect(decide().approvals).toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
    else if (mode === 'root-drift') {
      const before = decide();
      authority.humanReviewPolicy!.policy.humanReviewerActorIds = [17, 18];
      authority.humanReviewPolicy!.contentSha256 = publisherInventorySha256(authority.humanReviewPolicy!.policy);
      const after = decide();
      expect(after.approvals).toEqual(before.approvals);
      expect(after.decisionsSha256).not.toBe(before.decisionsSha256);
    } else expect(decide).toThrow(mode.startsWith('service-') ? 'review-required'
      : mode === 'missing' ? 'review-unavailable' : 'binding-mismatch');
  });


it.each(['valid', 'maximum-reviewers', 'non-string', 'over-bytes', 'malformed-json', 'non-object', 'unknown-field',
  'schema-version', 'kind', 'non-array', 'empty', 'over-reviewers', 'string-id', 'zero-id', 'unsafe-id',
  'duplicate-id', 'unordered', 'missing-final-lf', 'duplicate-field', 'numeric-alias', 'escaped-key'] as const)(
  'publisher-inventory-C63: review-a37 human policy format, %s', mode => {
    const value: Record<string, unknown> = { humanReviewerActorIds: [17, 18],
      kind: 'bugbot-publisher-human-reviewer-policy', schemaVersion: 1 };
    if (mode === 'maximum-reviewers' || mode === 'over-reviewers') value.humanReviewerActorIds =
      Array.from({ length: mode === 'maximum-reviewers' ? 1000 : 1001 }, (_, index) => index + 1);
    if (mode === 'unknown-field') value.source = 'review-body';
    if (mode === 'schema-version') value.schemaVersion = 2;
    if (mode === 'kind') value.kind = 'other';
    if (mode === 'non-array') value.humanReviewerActorIds = null;
    if (mode === 'empty') value.humanReviewerActorIds = [];
    if (mode === 'string-id') value.humanReviewerActorIds = ['17'];
    if (mode === 'zero-id') value.humanReviewerActorIds = [0];
    if (mode === 'unsafe-id') value.humanReviewerActorIds = [Number.MAX_SAFE_INTEGER + 1];
    if (mode === 'duplicate-id') value.humanReviewerActorIds = [17, 17];
    if (mode === 'unordered') value.humanReviewerActorIds = [18, 17];
    if (mode === 'numeric-alias') value.humanReviewerActorIds = [10];
    // Construct raw inputs independently; the production formatter must not
    // reject the malformed fixture before the parser under test sees it.
    let raw: unknown = JSON.stringify(value, null, 2) + '\n';
    if (mode === 'non-string') raw = 17;
    if (mode === 'over-bytes') raw = ' '.repeat(100_001);
    if (mode === 'malformed-json') raw = '{';
    if (mode === 'non-object') raw = '[]\n';
    if (mode === 'missing-final-lf') raw = String(raw).trimEnd();
    if (mode === 'duplicate-field') raw = String(raw).replace('"schemaVersion": 1', '"schemaVersion": 1,\n  "schemaVersion": 1');
    if (mode === 'numeric-alias') raw = String(raw).replace('10', '1e1');
    if (mode === 'escaped-key') raw = String(raw).replace('"kind"', '"\\u006bind"');
    if (mode === 'valid' || mode === 'maximum-reviewers') {
      const parsed = parseSetupPublisherHumanReviewPolicy(raw as string);
      expect(parsed).toEqual(value);
      expect(Object.isFrozen(parsed)).toBe(true);
      expect(Object.isFrozen(parsed.humanReviewerActorIds)).toBe(true);
    } else expect(() => parseSetupPublisherHumanReviewPolicy(raw as string)).toThrow('review-unavailable');
  });

it.each(['extra-field', 'repository-id', 'commit', 'digest', 'policy-schema', 'non-json-policy'] as const)(
  'publisher-inventory-C63: review-a37 authenticated policy shape, %s', fault => {
    const f = fixture(), root = f.authority.humanReviewPolicy!;
    if (fault === 'extra-field') Object.assign(root, { source: 'review-body' });
    if (fault === 'repository-id') root.repositoryId = 0;
    if (fault === 'commit') root.commit = 'not-a-commit';
    if (fault === 'digest') root.contentSha256 = 'not-a-digest';
    if (fault === 'policy-schema') (root.policy as unknown as Record<string, unknown>).kind = 'other';
    if (fault === 'non-json-policy') (root as unknown as Record<string, unknown>).policy = undefined;
    expect(() => decideSetupPublisherInventoryReview(f.document, f.locator, f.authority)).toThrow('review-unavailable');
  });

it('publisher-inventory-C63: review-a37 an unlisted service decision cannot veto a listed human approval', () => {
  const f = fixture();
  f.authority.reviewers.push({ id: 19, login: 'release-service', permission: 'admin' });
  f.authority.reviews.push({ ...f.review, id: 102, actorId: 19, actorLogin: 'release-service', state: 'CHANGES_REQUESTED',
    submittedAt: '2026-11-28T00:01:00Z', body: 'A service decision does not carry independent human authority.' });
  expect(decideSetupPublisherInventoryReview(f.document, f.locator, f.authority).approvals)
    .toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
});


it.each([
  { name: 'first measured visit preserves its input', usage: { visits: 0, bytes: 0 }, bytes: 17, expected: { visits: 1, bytes: 17 } },
  { name: 'both exact fixed boundaries remain admissible', usage: { visits: 2047, bytes: 99_999_999 }, bytes: 1,
    expected: { visits: 2048, bytes: 100_000_000 } },
  { name: 'one further visit is unresolved even without another byte', usage: { visits: 2048, bytes: 0 }, bytes: 0 },
  { name: 'one further byte is unresolved before the visit limit', usage: { visits: 0, bytes: 100_000_000 }, bytes: 1 },
])('publisher-inventory-C64: aggregate inspection work, $name', row => {
  const previous = { ...row.usage };
  if (row.expected) {
    const next = advanceSetupPublisherInventoryWork(row.usage, row.bytes);
    expect(next).toEqual(row.expected); expect(Object.isFrozen(next)).toBe(true);
  } else expect(() => advanceSetupPublisherInventoryWork(row.usage, row.bytes)).toThrow(expect.objectContaining({ reason: 'unresolved-closure' }));
  expect(row.usage).toEqual(previous);
});
