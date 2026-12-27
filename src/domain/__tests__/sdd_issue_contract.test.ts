import { assessSddCaseMinimum, assessSddOwner, countNewDistinctSddCases, isSddOwnerQuestion } from '../sdd_issue_contract';
import type { SddCatalogCapability } from '../sdd_catalog_compatibility';
import type { SddPlan } from '../pre_branch_sdd';
import { SddOwnershipFailure } from '../pre_branch_sdd';

const capability = (id: string, title: string, path: string): SddCatalogCapability => ({
  id, title, specs: [path], scope: title, status: 'implemented', owner: 'Maintainers', lastVerified: '2026-12-19',
  workflows: [], entrypoints: [], code: [], tests: [], documentation: [],
});
const catalog = [
  capability('issue-start-and-sdd-readiness', 'Uniform issue start and pre-branch SDD readiness', 'specs/pre-branch-sdd-gate.md'),
  capability('guarded-pull-request-approval', 'Guarded pull-request approval and setup readiness', 'specs/guarded-pull-request-approval.md'),
];
const plan = (capabilityId: string, path: string): SddPlan => ({
  action: 'update', capabilityId, path, reason: 'Existing catalogue owner chosen for the proposed product change.', questions: [],
});

describe('SDD issue contract (#1253)', () => {
  it('accepts only questions that ask for the catalog capability or SDD owner/path', () => {
    expect(isSddOwnerQuestion('Which catalog capability is responsible for this behavior?')).toBe(true);
    expect(isSddOwnerQuestion('Which catalog capability is responsible for running tests?')).toBe(false);
    expect(isSddOwnerQuestion('Which capability should own this behavior?')).toBe(true);
    expect(isSddOwnerQuestion('Which SDD should own this behavior?')).toBe(true);
    expect(isSddOwnerQuestion('Which SDD owns this behavior?')).toBe(true);
    expect(isSddOwnerQuestion('What is the SDD owner/path?')).toBe(true);
    expect(isSddOwnerQuestion('¿Qué capacidad del catálogo es responsable de este comportamiento?')).toBe(true);
    expect(isSddOwnerQuestion('Who is responsible for the deployment task?')).toBe(false);
    expect(isSddOwnerQuestion('Which workflow is responsible for the operational job?')).toBe(false);
    expect(isSddOwnerQuestion('Who owns the review process?')).toBe(false);
  });
  it('1253 C234: recognizes a verb-first question about who owns the SDD', () => {
    expect(isSddOwnerQuestion('Who should own this SDD for the behavior?')).toBe(true);
    expect(isSddOwnerQuestion('Who owns the SDD for this change?')).toBe(true);
    expect(isSddOwnerQuestion('Who should own the operational review task?')).toBe(false);
  });

  it('1253 C239: a catalog-owner question can refer to this change deictically', () => {
    expect(isSddOwnerQuestion('Which catalog capability should own this?')).toBe(true);
    expect(isSddOwnerQuestion('Which catalog capability is responsible for it?')).toBe(true);
    expect(isSddOwnerQuestion('Which catalog capability should own this operational job?')).toBe(false);
    expect(isSddOwnerQuestion('Who is responsible for this?')).toBe(false);
  });
  it('blocks the #1140 wrong owner before publication with the correct catalog candidate', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable after a neutral Review Check',
      'The SDD needs a numeric test budget.', plan(catalog[0].id, catalog[0].specs[0]), catalog))
      .toEqual({ status: 'mismatch', candidates: [{ id: catalog[1].id, paths: catalog[1].specs }] });
  });

  it('preserves the approval owner and an authorized change of owner', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog)).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[0].id, catalog[0].specs[0]), catalog,
      ['SDD owner: issue-start-and-sdd-readiness'])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval may remain mergeable',
      'SDD owner: specs/guarded-pull-request-approval.md',
      plan(catalog[0].id, catalog[0].specs[0]), catalog).status).toBe('mismatch');
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[0].id, catalog[0].specs[0]), catalog,
      ['The issue-start-and-sdd-readiness documentation was mentioned.']).status).toBe('ambiguous');
  });

  it('lets the latest explicit maintainer answer supersede a prior issue owner declaration', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      'SDD owner: guarded-pull-request-approval',
      plan(catalog[0].id, catalog[0].specs[0]), catalog,
      ['SDD owner: issue-start-and-sdd-readiness'])).toEqual({ status: 'aligned' });
  });

  it('uses a direct authorized catalog ID or path as the selected owner', () => {
    expect(assessSddOwner('Improve a workflow', 'Change the behavior.',
      plan(catalog[0].id, catalog[0].specs[0]), catalog, [catalog[0].id]))
      .toEqual({ status: 'aligned' });
    const nested = { ...catalog[1], specs: [...catalog[1].specs, 'specs/team/guarded.md'] };
    expect(assessSddOwner('Improve a workflow', 'Change the behavior.',
      plan(nested.id, nested.specs[0]), [catalog[0], nested], ['`specs/team/guarded.md`']))
      .toEqual({ status: 'mismatch', candidates: [{ id: nested.id,
        paths: ['specs/team/guarded.md', nested.specs[0]] }] });
  });

  it('uses a latest natural-language owner selection instead of falling back to title ranking', () => {
    const selected = catalog[0];
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(selected.id, selected.specs[0]), catalog,
      ['The owner is issue-start-and-sdd-readiness.'])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      ['The owning SDD should be specs/pre-branch-sdd-gate.md.'])).toEqual({
        status: 'mismatch', candidates: [{ id: selected.id, paths: selected.specs }],
      });
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      [catalog[1].id, 'I cannot choose an owner yet.']).status).toBe('ambiguous');
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      ['The owner is not guarded-pull-request-approval.']).status).toBe('ambiguous');
  });

  it('1253-C256: accepts an explicit responsible capability choice without inferring one from incidental prose', () => {
    const selected = catalog[0];
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(selected.id, selected.specs[0]), catalog,
      ['The responsible capability is issue-start-and-sdd-readiness.']))
      .toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      ['The responsible capability is not issue-start-and-sdd-readiness.']).status)
      .toBe('ambiguous');
  });

  it('preserves the case of registered SDD paths in direct answers and owner declarations', () => {
    const path = 'specs/team/Owner.md';
    const owner = { ...catalog[1], specs: [...catalog[1].specs, path] };
    const selected = plan(owner.id, path);
    expect(assessSddOwner('Improve a workflow', 'Change the behavior.', selected,
      [catalog[0], owner], [path])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Improve a workflow', `SDD owner: ${path}`, selected,
      [catalog[0], owner])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Improve a workflow', 'Change the behavior.', selected,
      [catalog[0], owner], ['specs/team/owner.md']).status).toBe('ambiguous');
  });

  it('does not silently accept an unknown direct authorized owner', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog, ['missing-capability']).status)
      .toBe('ambiguous');
    expect(assessSddOwner('Guarded approval may remain mergeable', '',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      ['The owner should be a future component.']).status).toBe('ambiguous');
  });

  it('presents both registered candidates when the issue declares conflicting SDD owners', () => {
    expect(assessSddOwner('Improve workflow',
      `SDD owner: ${catalog[0].id}\nSDD owner: ${catalog[1].id}`,
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'ambiguous', candidates: catalog.map(owner => ({ id: owner.id, paths: owner.specs })),
    });
  });

  it('fails closed when no registered capability can corroborate an owner', () => {
    expect(assessSddOwner('Improve workflow', 'Change the behavior.',
      plan(catalog[0].id, catalog[0].specs[0]), [])).toEqual({
      status: 'ambiguous', candidates: [],
    });
  });

  it('treats a capability ID and its exact path as one explicit owner', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      'SDD owner: guarded-pull-request-approval\nSDD owner: specs/guarded-pull-request-approval.md',
      plan(catalog[1].id, catalog[1].specs[0]), catalog)).toEqual({ status: 'aligned' });
  });

  it.each([
    '```text\nSDD owner: retired-capability\n```',
    '~~~markdown\nSDD owner: retired-capability\n~~~',
    '    SDD owner: retired-capability',
    '\tSDD owner: retired-capability',
  ])('ignores illustrative owner declarations in Markdown code: %s', example => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      `Example:\n${example}`, plan(catalog[1].id, catalog[1].specs[0]), catalog))
      .toEqual({ status: 'aligned' });
  });

  it('still applies a visible owner declaration after a fenced example', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      '```text\nSDD owner: retired-capability\n```\nSDD owner: issue-start-and-sdd-readiness',
      plan(catalog[1].id, catalog[1].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[0].id, paths: catalog[0].specs }],
    });
  });

  it('blocks an explicit owner contradiction without treating incidental SDD wording as ownership', () => {
    expect(assessSddOwner('Improve documentation', 'SDD owner: guarded-pull-request-approval',
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[1].id, paths: catalog[1].specs }],
    });
    expect(assessSddOwner('Guarded approval needs a new SDD', 'Write an SDD for the behavior.',
      plan(catalog[0].id, catalog[0].specs[0]), catalog).status).toBe('mismatch');
  });

  it('honors an explicit SDD path within a multi-document catalog owner', () => {
    const secondPath = 'specs/guarded-pull-request-approval-setup-and-doctor.md';
    const owner = { ...catalog[1], specs: [...catalog[1].specs, secondPath] };
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${secondPath}`,
      plan(owner.id, owner.specs[0]), [catalog[0], owner])).toEqual({
      status: 'mismatch', candidates: [{ id: owner.id, paths: [secondPath, owner.specs[0]] }],
    });
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${secondPath}`,
      plan(owner.id, secondPath), [catalog[0], owner])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${owner.id}`,
      plan(owner.id, secondPath), [catalog[0], owner])).toEqual({ status: 'aligned' });
  });

  it('asks for an owner when the request contains weak lexical evidence', () => {
    expect(assessSddOwner('Improve setup', '', plan(catalog[0].id, catalog[0].specs[0]), catalog).status)
      .toBe('ambiguous');
    expect(assessSddOwner('Fix pre-branch SDD readiness', '', plan(catalog[0].id, catalog[0].specs[0]), catalog))
      .toEqual({ status: 'aligned' });
  });

  it('does not accept a weaker selected owner when another owner has unique strong title evidence', () => {
    expect(assessSddOwner('Approval readiness', '',
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[1].id, paths: catalog[1].specs }],
    });
  });

  it('asks a maintainer when two catalog owners have equally strong behavior evidence', () => {
    const tied = [...catalog, capability('guarded-deployment-approval', 'Guarded deployment approval',
      'specs/guarded-deployment-approval.md')];
    expect(assessSddOwner('Guarded approval', '',
      plan(catalog[1].id, catalog[1].specs[0]), tied)).toEqual({ status: 'ambiguous', candidates: [
      { id: catalog[1].id, paths: catalog[1].specs },
      { id: tied[2].id, paths: tied[2].specs },
    ] });
  });

  it('bounds five equally credible owners to four without choosing one', () => {
    const owners = Array.from({ length: 5 }, (_, index) => capability(
      `owner-${index + 1}`, 'Shared workflow readiness', `specs/owner-${index + 1}.md`));
    const result = assessSddOwner('Shared workflow readiness', '',
      plan(owners[0].id, owners[0].specs[0]), owners);
    expect(result).toEqual({ status: 'ambiguous', candidates: owners.slice(0, 4)
      .map(owner => ({ id: owner.id, paths: owner.specs })) });
  });

  it('blocks a one-point owner margin instead of treating it as unique', () => {
    const close = [capability('guarded-approval-setup', 'Guarded approval setup', 'specs/guarded-approval-setup.md'),
      capability('guarded-deployment-approval', 'Guarded approval deployment', 'specs/guarded-deployment-approval.md')];
    expect(assessSddOwner('Guarded approval setup', 'Deployment behavior also changes.',
      plan(close[0].id, close[0].specs[0]), close).status).toBe('ambiguous');
  });

  it('uses the requested behavior when a generic title and a wrong owner disagree', () => {
    expect(assessSddOwner('Improve setup', 'Guarded pull request approval must require a trusted Review.',
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[1].id, paths: catalog[1].specs }],
    });
  });

  it('preserves all catalog paths and offers alternatives for an unknown explicit owner', () => {
    const owner = { ...catalog[1], specs: [...catalog[1].specs, 'specs/guarded-pull-request-approval-setup-and-doctor.md'] };
    const result = assessSddOwner('Guarded approval', 'SDD owner: missing-capability',
      plan(catalog[0].id, catalog[0].specs[0]), [catalog[0], owner]);
    expect(result).toEqual({ status: 'ambiguous', candidates: [
      { id: owner.id, paths: owner.specs }, { id: catalog[0].id, paths: catalog[0].specs },
    ] });
  });

  it('keeps bounded diagnostics for a catalog owner with more than eight SDDs', () => {
    const paths = Array.from({ length: 14 }, (_, index) => `specs/approval-${index + 1}.md`);
    const owner = { ...catalog[1], specs: paths };
    const result = assessSddOwner('Guarded approval', 'SDD owner: guarded-pull-request-approval',
      plan(catalog[0].id, catalog[0].specs[0]), [catalog[0], owner]);
    expect(result).toEqual({ status: 'mismatch', candidates: [{ id: owner.id, paths }] });
    if (result.status === 'aligned') throw new Error('Expected owner mismatch.');
    expect(() => new SddOwnershipFailure('behavior-owner-mismatch', result.candidates)).not.toThrow();
  });

  it('keeps a safe owner diagnostic when a catalog capability has more than 32 paths', () => {
    const paths = Array.from({ length: 33 }, (_, index) => `specs/approval-${index + 1}.md`);
    const owner = { ...catalog[1], specs: paths };
    const result = assessSddOwner('Approval setup', `SDD owner: ${paths[32]}`,
      plan(catalog[0].id, catalog[0].specs[0]), [catalog[0], owner]);
    expect(result.status).toBe('mismatch');
    if (result.status === 'aligned') throw new Error('Expected owner mismatch.');
    expect(result.candidates[0].paths).toHaveLength(32);
    expect(result.candidates[0].paths[0]).toBe(paths[32]);
    expect(() => new SddOwnershipFailure('behavior-owner-mismatch', result.candidates)).not.toThrow();
  });

  it('asks a human to confirm a new owner when catalog evidence is weak', () => {
    const proposed = { ...plan('new-capability', 'specs/new-capability.md'), action: 'new' as const };
    expect(assessSddOwner('Improve workflow', '', proposed, catalog).status).toBe('ambiguous');
    expect(assessSddOwner('Improve workflow', 'SDD owner: new-capability', proposed, catalog))
      .toEqual({ status: 'aligned' });
    expect(assessSddOwner('Improve workflow',
      'SDD owner: new-capability\nSDD owner: specs/new-capability.md', proposed, catalog))
      .toEqual({ status: 'aligned' });
    expect(assessSddOwner('Improve workflow',
      'SDD owner: new-capability\nSDD owner: specs/other.md', proposed, catalog).status)
      .toBe('ambiguous');
  });

  it('allows an explicit capability to own a new companion path', () => {
    expect(assessSddOwner('Guarded approval setup', 'SDD owner: guarded-pull-request-approval',
      { ...plan(catalog[1].id, 'specs/guarded-approval-companion.md'), action: 'companion' }, catalog))
      .toEqual({ status: 'aligned' });
  });

  it('1253 C65: an explicit owning SDD path permits only companions under that owner', () => {
    expect(assessSddOwner('Guarded approval setup',
      'SDD owner: specs/guarded-pull-request-approval.md',
      { ...plan(catalog[1].id, 'specs/guarded-approval-companion.md'), action: 'companion' }, catalog))
      .toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval setup',
      'SDD owner: specs/guarded-pull-request-approval.md',
      { ...plan(catalog[0].id, 'specs/other-companion.md'), action: 'companion' }, catalog).status)
      .toBe('mismatch');
  });

  it('reads the explicit #1140 budget but not unrelated historical counts', () => {
    expect(assessSddCaseMinimum('The SDD needs a numeric test budget of at least 12 distinct new or strengthened cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The previous 174 cases ran. Five old cases failed.', [])).toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases failed.', [])).toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Previous 174 cases failed\nAt least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('treats unique and independent cases as distinct explicit minima', () => {
    expect(assessSddCaseMinimum('At least 12 unique test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The SDD requires at least 7 independent test cases.', []))
      .toEqual({ status: 'minimum', value: 7 });
    expect(assessSddCaseMinimum('Previously, at least 12 unique test cases were required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('does not silently bind a past-tense case requirement without an explicit current reaffirmation', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases were required. Now at least 6 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('At least 12 distinct cases were required and still apply.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a completed test count does not become a new case floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases were tested.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases have been validated.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Al menos 12 casos fueron probados.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases were tested. Now at least 6 new cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('At least 12 distinct cases must be tested.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C183: a completed addition is evidence of past work, not a binding floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases have already been added.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases have already been added. Now at least 6 new cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('At least 12 distinct cases must be added.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C184: comma-separated modifiers retain an explicit minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct, independent test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct, independent test cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct, independent test cases have already been added.', []))
      .toEqual({ status: 'none' });
  });

  it('keeps a current minimum after historical context in the same sentence', () => {
    expect(assessSddCaseMinimum('The previous run had 174 cases, but now at least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No minimum applied previously; now at least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('En la ejecución anterior había al menos 174 casos, pero ahora al menos 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: recognizes a verb-first case floor without treating a denial as binding', () => {
    expect(assessSddCaseMinimum('We need 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('We do not need 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Could we need 12 distinct cases?', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: recognizes Spanish numeric verb-first case floors without binding denials', () => {
    expect(assessSddCaseMinimum('Se requieren 12 casos distintos.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Necesitamos 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Requerimos 12 pruebas.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No se requieren 12 casos distintos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('No necesitamos 12 casos nuevos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('¿Se requieren 12 casos distintos?', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Se requieren 12 casos distintos. Al menos 6 pruebas adicionales.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review C171: binds first-person singular Spanish case floors and clarifies denials', () => {
    expect(assessSddCaseMinimum('Necesito 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Requiero 12 pruebas.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No necesito 12 casos nuevos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('No requiero 12 pruebas.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('¿Necesito 12 casos nuevos?', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Necesito doce casos nuevos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Necesito 12 casos nuevos. Requiero 6 pruebas.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review C173: does not lose a current reference to a future-only floor', () => {
    expect(assessSddCaseMinimum('If we need 12 cases later, the same minimum applies now.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('If we need 12 cases later, we will discuss it then.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C250: a future-only floor reaffirmed as the current count needs clarification', () => {
    expect(assessSddCaseMinimum('If we need 12 cases later, that count is required now.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('If we need 12 cases later, that count will be considered then.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C265: a current numeric floor after a future condition cannot disappear with the whole clause', () => {
    expect(assessSddCaseMinimum('If we need 12 cases later, we need at least 6 cases now.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('If broader coverage is added later, at least 6 cases are required now.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('If broader coverage is added later, at least 12 cases are required then.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C271: a trailing future condition cannot make a current floor unconditional', () => {
    expect(assessSddCaseMinimum('At least 6 cases are required now, if broader coverage is added later.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 6 cases are required now. If broader coverage is added later, add more cases.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('If we need at least 12 cases later, no minimum applies now.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('If we need at least 12 cases later, at least 6 cases are required now.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review C174: binds an explicit case floor and clarifies a denial', () => {
    expect(assessSddCaseMinimum('The case floor is at 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The case floor at 12 distinct cases is not required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('asks on conflicting current minima and lets a later authorized answer resolve them', () => {
    const issue = 'At least 12 distinct cases. At least 15 distinct cases.';
    expect(assessSddCaseMinimum(issue, [])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue, ['At least 15 distinct new cases.'])).toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue, ['No minimum applies.'])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue, ['This replaces the issue minimum: no minimum applies.']))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('No minimum applies. At least 12 distinct cases.', [])).toEqual({ status: 'ambiguous' });
  });

  it('retains a current minimum after historical wording and rejects negated minima', () => {
    expect(assessSddCaseMinimum('Previously, we tested 5 cases; now require at least 12 distinct new cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The previous minimum of at least 12 distinct new cases still applies.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The previous minimum of at least 12 distinct new cases is unclear.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are not required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: optional case minima require clarification rather than becoming binding', () => {
    expect(assessSddCaseMinimum('A minimum of 12 distinct test cases is optional.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are non-mandatory.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Un mínimo de 12 casos nuevos es opcional.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases, but this lower bound is optional.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases; this minimum is optional.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases, but optional audit logs may be added.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253-C257: a possible case count does not become an operative floor', () => {
    expect(assessSddCaseMinimum('We could have at least 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required. We could have extra cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: an unnecessary case count cannot become a binding floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct test cases are unnecessary.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct test cases are not unnecessary.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a denied or tentative requirement never binds a case minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases could be included if useful.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are recommended.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are recommended. At least 15 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum('At least 12 distinct cases may be included if useful.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos podrían ser incluidos si conviene.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases could be included if useful.',
      ['At least 12 distinct cases are required.']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Extra audit cases may be included.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('We do not require at least 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("We don't require at least 12 distinct new cases.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases may be required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases might be needed.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('No requerimos al menos 12 casos nuevos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos podrían ser necesarios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a denied replacement cannot lower an explicit issue minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.',
      ['This replaces nothing; at least 5 distinct new cases.']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a nonbinding minimum is a clarification, not a requirement', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases are not a hard requirement.', []))
      .toEqual({ status: 'ambiguous' });
  });
  it('1253 C233: a directive not to treat a number as binding cannot set a case floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases are mentioned, but do not treat that as a binding minimum.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases; do not count that as a required floor.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required, but do not treat logging as a binding minimum.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: no need to have a minimum cannot bind its number', () => {
    expect(assessSddCaseMinimum('There is no need to have at least 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There is no need to meet at least 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('does not silently lower an explicit issue minimum through a conflicting answer', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.',
      ['At least 5 distinct new cases.'])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.',
      ['This replaces the earlier minimum: at least 5 distinct new cases.']))
      .toEqual({ status: 'minimum', value: 5 });
  });

  it('accepts the exact replacement answers suggested by the clarification card', () => {
    const issue = 'At least 12 distinct new cases are required.';
    expect(assessSddCaseMinimum(issue, ['This replaces the issue minimum: no minimum applies.']))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum(issue, ['This replaces the issue minimum: at least 15 distinct new cases.']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue, ['Esta respuesta reemplaza el mínimo indicado: sin mínimo.']))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum(issue, ['Esta respuesta reemplaza el mínimo indicado: al menos 15 casos.']))
      .toEqual({ status: 'minimum', value: 15 });
  });

  it('1253 review: an explicit replacement excludes only the superseded minimum', () => {
    const issue = 'At least 12 distinct cases are required.';
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum of 12 distinct cases with at least 15 distinct cases.']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue,
      ['At least 15 distinct cases instead of the issue minimum of 12 distinct cases.']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue,
      ['At least 15 distinct cases rather than the issue minimum of 12 distinct cases.']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue,
      ['At least 15 distinct cases rather than no minimum.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['No minimum instead of the issue minimum of 12 distinct cases.']))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum(issue,
      ['At least 15 distinct cases rather than the issue minimum.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['Instead of the issue minimum of 12 distinct cases, choose a count later.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['At least 15 distinct cases instead of the issue minimum of 12 distinct cases or at least 20 distinct cases.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum of 12 distinct cases with no minimum.']))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum of 12 distinct cases with a new count to be decided.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['Esta respuesta reemplaza el mínimo indicado de 12 casos por al menos 15 casos.']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum of 12 distinct cases with at least 15 distinct cases or at least 20 distinct cases.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['The issue minimum of 12 distinct cases and at least 15 distinct cases both apply.']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C241: a current-first replacement supersedes the older minimum without a connector', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.',
      ['A current minimum of 5 distinct cases replaces the previous minimum of 12 distinct cases.']))
      .toEqual({ status: 'minimum', value: 5 });
  });

  it('1253 C247: a correction naming only the old floor cannot choose a new minimum', () => {
    expect(assessSddCaseMinimum('Se requieren al menos 12 casos distintos.',
      ['Esto corrige el mínimo anterior de 12 casos distintos.'], 'es-ES'))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C248: two current floors before a replacement leave the minimum ambiguous', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.',
      ['A current minimum of 5 distinct cases or 6 distinct cases replaces the previous minimum of 12 distinct cases.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.',
      ['A current minimum of 5 distinct cases or at least 6 distinct cases replaces the previous minimum of 12 distinct cases.']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C249: two asserted current floors before a replacement require clarification', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.',
      ['A current minimum of 5 distinct cases and another current minimum of 6 distinct cases replace the previous minimum of 12 distinct cases.']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C242: additional distinct test cases establish an explicit floor', () => {
    expect(assessSddCaseMinimum('At least 12 additional distinct test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C244: a propositional denial cannot establish a case floor', () => {
    expect(assessSddCaseMinimum('It is not the case that at least 12 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required while it is not the case that logging is required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C245: a denied obligation to add cases cannot establish a floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases do not have to be added.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required while logs do not have to be added.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('accepts supported four-digit minima and asks when the explicit value exceeds the row envelope', () => {
    expect(assessSddCaseMinimum('At least 1,000 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 1000 });
    expect(assessSddCaseMinimum('Al menos 1.000 casos nuevos distintos.', [], 'es-ES'))
      .toEqual({ status: 'minimum', value: 1000 });
    expect(assessSddCaseMinimum('At least 8191 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 8191 });
    expect(assessSddCaseMinimum('At least 8192 distinct new cases are required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C219: grouped prose counts follow the effective issue locale', () => {
    expect(assessSddCaseMinimum('At least 1.000 distinct cases are required.', [], 'en-US'))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 1,000 casos distintos.', [], 'es-ES'))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 1,000 distinct cases are required.', [], 'fr-FR'))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 1,000.000 distinct cases are required.', [], 'en-US'))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 1,000 distinct cases are required.', [], 'en-US'))
      .toEqual({ status: 'minimum', value: 1000 });
    expect(assessSddCaseMinimum('Al menos 1.000 casos distintos.', [], 'es-ES'))
      .toEqual({ status: 'minimum', value: 1000 });
  });

  it('1253 review: an out-of-range issue floor needs an explicit replacement before it can be lowered', () => {
    const issue = 'At least 9000 distinct new cases are required.';
    expect(assessSddCaseMinimum(issue, ['8191'])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum of 9000 distinct cases with at least 8191 distinct cases.']))
      .toEqual({ status: 'minimum', value: 8191 });
  });

  it('1253 review: negated grouped minima never become binding', () => {
    expect(assessSddCaseMinimum('We do not need at least 1,000 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 1.000 distinct cases are not needed.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('No se necesitan al menos 1.000 casos.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: test-case phrasing and localized equivalents preserve the minimum', () => {
    expect(assessSddCaseMinimum('Minimum of 12 distinct test cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Al menos 12 casos de prueba nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 new distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: copular minimum wording remains an enforceable count', () => {
    expect(assessSddCaseMinimum('The minimum is 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('El mínimo es de 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a question about a numeric minimum requires an authorized answer', () => {
    const question = 'Should we require a minimum of 12 distinct cases?';
    expect(assessSddCaseMinimum(question, [])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(question, ['At least 12 distinct cases.']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('¿Debemos exigir un mínimo de 12 casos nuevos?', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a declarative mandatory minimum remains binding', () => {
    expect(assessSddCaseMinimum('Must include at least 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Debemos incluir al menos 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Must we include at least 12 distinct cases', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: number-first minimum wording cannot disappear', () => {
    expect(assessSddCaseMinimum('12 distinct cases are the minimum.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 casos nuevos son el mínimo.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 distinct cases form the minimum.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('12 distinct cases must be included.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 distinct cases must not be included.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: lower-bound wording binds an explicit case minimum', () => {
    expect(assessSddCaseMinimum('No fewer than 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No less than 12 test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No menos de 12 casos de prueba nuevos son obligatorios.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No fewer than 12 distinct cases are optional.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('12+ distinct new test cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 + casos de prueba nuevos son obligatorios.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: contracted negations cannot bind a case minimum', () => {
    expect(assessSddCaseMinimum("At least 12 distinct new cases isn't needed.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct test cases aren't necessary.", []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: modal negation does not turn a rejected minimum into a requirement', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases should not be required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('No deberían requerirse al menos 12 casos nuevos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("We shouldn't require at least 12 distinct new cases.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('We should not require at least 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a stated minimum that is not mandatory asks for clarification', () => {
    expect(assessSddCaseMinimum('A minimum of 12 distinct test cases is not mandatory.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Un mínimo de 12 casos de prueba no es obligatorio.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There is no requirement to have at least 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: an adjacent denial cannot turn the stated minimum into a requirement', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases; this is not required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos distintos; esto no es obligatorio.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases; logging is not required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. They are unnecessary.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. These cases are unnecessary.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Logging is unnecessary.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: an unrelated coordinated denial does not revoke a current case minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required, and test case logging is not required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required and test case logging is not required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required, and this is not required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required and this is not required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a later conditional minimum is not a present issue requirement', () => {
    expect(assessSddCaseMinimum('If broader coverage is added later, 12 distinct cases are required.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required if broader coverage is added later.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('If broader coverage is added later, 12 distinct cases are required. Now at least 6 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: negative necessity and indirect questions cannot establish a floor', () => {
    expect(assessSddCaseMinimum('We need not meet a minimum of 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The issue asks whether at least 12 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('It is unclear whether at least 12 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: no-minimum answers must explicitly replace an ambiguous issue floor', () => {
    const issue = 'At least 12 distinct cases. At least 15 distinct cases.';
    expect(assessSddCaseMinimum(issue, ['No minimum applies.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue, ['This replaces the issue minimum: no minimum applies.']))
      .toEqual({ status: 'none' });
  });

  it('1253 review: a separate not-a-requirement sentence denies only its adjacent minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases. This is not a requirement.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases. Logging is not a requirement.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: historical clauses do not make a later denial adjacent to a current minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases. The previous minimum was 5 cases. This is not required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases. This is not required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a denied replacement cannot lower an issue minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct new cases are required.',
      ['This does not replace the issue minimum: at least 5 distinct new cases.']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos nuevos.',
      ['Esto no reemplaza el mínimo del issue: al menos 5 casos nuevos.']))
      .toEqual({ status: 'ambiguous' });
  });

  it('asks whether a last-run minimum remains current without losing a separate current minimum', () => {
    expect(assessSddCaseMinimum('The last run minimum was at least 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The last run minimum was at least 12 distinct new cases; now at least 15 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 15 });
  });

  it('1253 review: accepts a numeric-only answer to the current case-minimum question', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases. At least 15 distinct cases.', ['15']))
      .toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum('At least 12 distinct cases.', ['15']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C211: asks for an absolute floor when an issue asks for twelve more cases', () => {
    expect(assessSddCaseMinimum('Need 12 more distinct cases.', [])).toEqual({ status: 'ambiguous' });
  });

  it('1253 C214: accepts a sentence-final period in a bare numeric answer', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases. At least 15 distinct cases.', ['12.']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases. At least 15 distinct cases.', ['12,']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12, distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: asks about an explicitly unsupported zero minimum', () => {
    expect(assessSddCaseMinimum('At least 0 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C182: zero requires an affirmative replacement, not a bare number', () => {
    expect(assessSddCaseMinimum('At least 0 distinct new cases.', ['12']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 0 distinct new cases.',
      ['This replaces the issue minimum with at least 12 distinct new cases.']))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: does not bind an explicitly old minimum', () => {
    expect(assessSddCaseMinimum('In the past, at least 12 distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('In the past, at least 12 distinct cases were required. Now at least 6 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The old minimum was at least 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(
      'Previously, the minimum was at least 12 distinct new cases; it is unclear whether that minimum still applies', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('An earlier minimum was at least 8 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Previously, no minimum applied.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 review: an unrelated required rollback does not turn a past case count into a minimum', () => {
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases failed, so a rollback was required.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases were required, so a rollback followed.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: recognizes number-first or-more case floors without treating historical counts as current', () => {
    expect(assessSddCaseMinimum('12 or more distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Previously, 12 or more distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a denied action cannot establish a numeric minimum', () => {
    expect(assessSddCaseMinimum('Do not set a minimum of 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("Don't impose a minimum of 12 distinct cases.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Set a minimum of 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a spelled-out case floor asks for clarification instead of vanishing', () => {
    expect(assessSddCaseMinimum('At least twelve distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least zero distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos cero casos distintos son necesarios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Debemos incluir doce casos distintos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('We need twelve distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('This change requires twelve distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least thirty distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least twenty-three distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos treinta y dos casos distintos son necesarios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The SDD must include twelve distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The SDD should add thirty-two distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Previously, at least twelve distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous run needed twelve distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous run tested twelve cases.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C200: a copular written case minimum requires numeric clarification', () => {
    expect(assessSddCaseMinimum('The minimum is five cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('El mínimo es cinco casos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The minimum is not five cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous run tested five cases.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 review: a number-first spelled-out required floor asks for digits', () => {
    expect(assessSddCaseMinimum('Twelve distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Doce casos son obligatorios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Twelve distinct cases were tested.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 review: recognizes modal-first numeric case requirements', () => {
    expect(assessSddCaseMinimum('Must include 12 distinct new cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The change must include at least 12 distinct new cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Must not include 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('May include 12 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C185: a copular modal sets a current floor and unresolved variants block', () => {
    expect(assessSddCaseMinimum('There must be 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('There must be at least 12 distinct new cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('There must not be 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There must be 12 different cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Previously, there must be 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C186: a dozen is an explicit unresolved floor, not completed history', () => {
    expect(assessSddCaseMinimum('At least a dozen distinct test cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Previously, at least a dozen distinct test cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('A dozen cases were tested.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C285: half a dozen cases requires digits while completed history does not', () => {
    expect(assessSddCaseMinimum('At least half a dozen distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Half a dozen cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Previously, half a dozen cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Half a dozen cases were tested.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C188: an unrelated retry count does not become a case-floor question', () => {
    expect(assessSddCaseMinimum('There must be 3 retry attempts before the test cases are rerun.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('There must be 12 different cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C189: a bounded multiword case phrase remains unresolved without absorbing other counts', () => {
    expect(assessSddCaseMinimum('There must be 12 independent integration cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There must be 12 new independent integration test cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There must be 3 retry attempts before the test cases are rerun.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('There must be 3 retries and the test cases must run.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C190: spelled-out comparative floors require a numeric clarification', () => {
    expect(assessSddCaseMinimum('Twelve or more distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Doce o más casos son obligatorios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Twelve or more distinct cases were tested.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C191: case ranges ask for clarification without absorbing retry ranges', () => {
    expect(assessSddCaseMinimum('We need between 12 and 15 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Entre 12 y 15 casos distintos son necesarios.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('We need 12-15 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('We need between 3 and 5 retry attempts before the test cases run.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C194: a required range cannot bind its upper endpoint or a date', () => {
    expect(assessSddCaseMinimum('12-15 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Between 12 and 15 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The 2026-12-23 cases are tracked separately.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C195: completed failed-case counts are observations, not current floors', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases failed.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases failed. At least 4 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 4 });
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases failed.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C203: an observed count is historical while a separate required floor still binds', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases were observed.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases have been observed.', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct cases were observed. At least 4 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 4 });
    expect(assessSddCaseMinimum('Al menos 12 casos fueron observados.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C204: a bare copular case floor binds without absorbing a denial or history', () => {
    expect(assessSddCaseMinimum('The case floor is 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The case floor is at 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The case floor is not 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous case floor was 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C215: clarifies a previous floor unless a separate current floor resolves it', () => {
    expect(assessSddCaseMinimum('The previous case floor was 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous run needed 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The previous case floor was 12 distinct cases. Now at least 5 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 5 });
    expect(assessSddCaseMinimum('The previous run tested twelve cases.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C216: bare grouped answers cannot override a locale-sensitive budget question', () => {
    const conflicting = 'At least 12 distinct cases. At least 15 distinct cases.';
    expect(assessSddCaseMinimum(conflicting, ['1,000'])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(conflicting, ['1.000'])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(conflicting, ['1000'])).toEqual({ status: 'minimum', value: 1000 });
  });

  it('1253 C205: a bare denial after a case floor requires clarification', () => {
    expect(assessSddCaseMinimum("The case floor is 12 distinct cases, but isn't required.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The case floor is 12 distinct cases, but logging is not required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum("The case floor is 12 distinct cases. It isn't required.", []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C206: past-perfect requirements remain historical until reaffirmed', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases had been required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases had been required. Now at least 6 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 6 });
    expect(assessSddCaseMinimum('At least 12 distinct cases had been required and still apply.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases had been tested.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C207: per-area case floors require clarification of scope', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases in each of 3 areas.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases per area.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases for every module.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases in each of 3 areas.', ['36']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases in each of 3 areas.',
      ['The current global minimum is 36 distinct cases and replaces the previous minimum.']))
      .toEqual({ status: 'minimum', value: 36 });
    expect(assessSddCaseMinimum('At least 12 distinct cases in each of 3 areas.',
      ['Replaces the previous minimum of 12 distinct cases per area with a minimum of 36 distinct cases globally.']))
      .toEqual({ status: 'minimum', value: 36 });
    expect(assessSddCaseMinimum('Per area, at least 12 distinct cases are required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos en cada una de 3 áreas.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos por área.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases for the whole project.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C262: a global count does not silently discharge a separate per-area floor', () => {
    expect(assessSddCaseMinimum(
      'At least 12 distinct cases globally. Every area must have at least 2 distinct cases.', [],
    )).toEqual({ status: 'ambiguous' });
  });

  it('1253 C281: a current per-area allocation remains scoped beside a global floor', () => {
    expect(assessSddCaseMinimum('A global minimum of 3 cases is required. At least 3 cases in each area.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('A global minimum of 3 cases is required. Each area should include 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('A global minimum of 3 cases instead of 3 cases in each area.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C228: a mandatory per-module floor stays scoped after a copular obligation', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required for every module.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases must be included in each of 3 modules.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required for the whole project.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C229: a leading per-module obligation cannot become a global floor', () => {
    expect(assessSddCaseMinimum('Each module must have at least 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Every component needs at least 8 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The project must have at least 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C208: fenced or inline answer examples cannot replace the issue minimum', () => {
    const issue = 'At least 12 distinct new cases are required.';
    expect(assessSddCaseMinimum(issue,
      ['Example:\n```text\nThis replaces the issue minimum with at least 5 distinct new cases.\n```']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum(issue,
      ['Example: `This replaces the issue minimum with at least 5 distinct new cases.`']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum(issue, ['Example:\n```text\nNo minimum.\n```']))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum(issue,
      ['This replaces the issue minimum with at least 5 distinct new cases.']))
      .toEqual({ status: 'minimum', value: 5 });
  });

  it('1253 C196: different cases states the same explicit distinct-case floor', () => {
    expect(assessSddCaseMinimum('At least 12 different cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 different cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('There must be 12 different cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 different cases failed.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C197: mandatory have and has-to forms bind a distinct-case floor', () => {
    expect(assessSddCaseMinimum('The SDD must have 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The SDD must have 12 distinct new cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The SDD has to include 12 distinct cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The SDD must not have 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C199: an unrelated contracted denial does not revoke a current floor', () => {
    expect(assessSddCaseMinimum("At least 12 distinct cases are required and test case logging isn't required.", []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum("At least 12 distinct cases are required and the minimum isn't required.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct cases are required and those cases aren't required.", []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a number-first required case floor binds without swallowing historical or denied wording', () => {
    expect(assessSddCaseMinimum('12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('12 casos son obligatorios.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('Previously, 12 distinct cases were required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('12 distinct cases are not required.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: contracted copular denial cannot turn a case count into a requirement', () => {
    expect(assessSddCaseMinimum("Having at least 12 distinct cases isn't a requirement.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct cases aren't an obligation.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct cases wasn't a hard requirement.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are a requirement.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: asks about a denied requirement instead of enforcing it', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are not a requirement.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: modal mandatory wording cannot bind a case minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct test cases should not be mandatory.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct test cases shouldn't be mandatory.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Al menos 12 casos no deberían ser obligatorios.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 review: a contracted denial in the next sentence cancels a stated minimum', () => {
    expect(assessSddCaseMinimum("At least 12 distinct cases. It isn't required.", []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases. It is not required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases. It is required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: an unparsed comparative case floor requires clarification', () => {
    expect(assessSddCaseMinimum('More than 5 distinct new cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Más de 5 casos nuevos distintos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Previously more than 5 cases failed.', []))
      .toEqual({ status: 'none' });
  });

  it('1253 C176: fenced and inline examples cannot authorize an issue case floor', () => {
    expect(assessSddCaseMinimum('Change the workflow.\n\n```text\nAt least 12 distinct new cases.\n```', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Change the workflow. Example: `At least 12 distinct new cases.`', []))
      .toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('At least 12 distinct new cases.\n\n```text\nAt least 8 distinct cases.\n```', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C177: necessity denials do not authorize a case floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases need not be included.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum("At least 12 distinct cases needn't be included.", []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C178: a separate referential denial disputes the preceding case floor', () => {
    expect(assessSddCaseMinimum('The case floor is at 12 distinct cases. The case floor is not required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('The case floor is at 12 distinct cases. The case floor is required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C179: tentative sufficiency cannot become a binding minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases could be enough.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C222: should or would be sufficient asks before imposing a case floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases should be enough.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases would be sufficient.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases must be included.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C223: a Spanish spelled-out first-person floor asks for digits', () => {
    expect(assessSddCaseMinimum('Requerimos doce casos distintos.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Requerimos 12 casos distintos.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C226: a spelled-out copular requirement asks for digits', () => {
    expect(assessSddCaseMinimum('There must be a dozen cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There should be a dozen distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('There must be 12 cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C272: never-required wording cannot authorize a case floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are never required.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C273: a referential nonbinding statement disputes the earlier minimum', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. That minimum is not binding.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required, but that minimum is not considered binding.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. That minimum remains binding.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C274: a separate per-area count cannot be collapsed into a global floor', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each platform gets 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Each platform gets 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each platform has a status page.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases in each area.',
      ['The current minimum of 36 distinct cases globally replaces the previous minimum of 12 distinct cases per area.']))
      .toEqual({ status: 'minimum', value: 36 });
  });

  it('1253 C278: a per-area floor with a mandatory phrase cannot collapse into a global count', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area requires at least 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Each area requires at least 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Each area needs a minimum of 3 cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('For each area, include at least 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('In each area, include at least 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. In each area, include at least 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Each area has to include at least 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area has to include at least 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area has to include at least 12 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area has to include 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area needs a status page.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C286: should include a per-area count cannot become a global minimum', () => {
    expect(assessSddCaseMinimum('Each area should include 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. Each area should include 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C288: a collective area allocation cannot become a global minimum', () => {
    expect(assessSddCaseMinimum('All areas should include 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. All areas should include 3 distinct cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C292: overlapping floor grammar cannot invalidate one historical replacement', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.',
      ['At least 15 distinct cases are required instead of the issue minimum of 12 distinct cases.']))
      .toEqual({ status: 'minimum', value: 15 });
  });

  it('1253 C293: an answer cannot collapse a per-area allocation into a global floor', () => {
    expect(assessSddCaseMinimum('Each area has to include 3 distinct cases.', ['3']))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('All areas should include 3 distinct cases.', ['3']))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C294: a same-clause binding denial blocks an explicit floor', () => {
    expect(assessSddCaseMinimum('Minimum of 12 distinct cases is not binding.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Minimum of 12 distinct cases is binding.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C295: a numbered adjacent denial cannot leave the floor binding', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. The 12 distinct cases are not a requirement.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. The 12 distinct cases remain a requirement.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: an adverb between negation and binding does not preserve a floor', () => {
    expect(assessSddCaseMinimum('Minimum of 12 distinct cases is not currently binding.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required. That minimum is not yet binding.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('Minimum of 12 distinct cases is currently binding.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required, but logging is not currently binding.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required and logging is not currently binding.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 review: a recognized floor cannot hide an additive unparsed requirement', () => {
    expect(assessSddCaseMinimum('At least 12 distinct cases are required, plus 6 additional cases.', []))
      .toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum('At least 12 distinct cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('1253 C275: historical observations cannot settle a denied written minimum', () => {
    expect(assessSddCaseMinimum('The minimum is not five cases. The previous run tested five cases.', []))
      .toEqual({ status: 'ambiguous' });
  });

  it('1253 C276: an explicit catalog-owner question retains answer provenance', () => {
    expect(isSddOwnerQuestion('Which catalog owner should own this behavior?')).toBe(true);
    expect(isSddOwnerQuestion('Which catalog owner should own the response schema?')).toBe(true);
    expect(isSddOwnerQuestion('Who should own the operational review task?')).toBe(false);
  });

  it('1253 C180: fenced catalog examples cannot corroborate the selected SDD owner', () => {
    const example = 'Change the workflow.\n\n```text\nGuarded pull-request approval and setup readiness.\n```';
    expect(assessSddOwner('Improve a workflow', example,
      plan(catalog[1].id, catalog[1].specs[0]), catalog).status).toBe('ambiguous');
    expect(assessSddOwner('Improve a workflow',
      'Guarded pull-request approval and setup readiness.',
      plan(catalog[1].id, catalog[1].specs[0]), catalog).status).toBe('aligned');
    expect(assessSddOwner('Improve a workflow',
      'Change the workflow.\n\n<!--\nSDD owner: guarded-pull-request-approval\n-->\n\n'
        + '```text\nSDD owner: guarded-pull-request-approval\n```',
      plan(catalog[1].id, catalog[1].specs[0]), catalog).status).toBe('ambiguous');
    expect(assessSddOwner('Improve a workflow', 'Change the workflow.',
      plan(catalog[1].id, catalog[1].specs[0]), catalog,
      ['```text\nSDD owner: guarded-pull-request-approval\n```']).status).toBe('ambiguous');
  });

  it('counts only the validated section-14 inventory and excludes inherited cases', () => {
    const markdown = '## 13. Prior examples\n\n| Case ID | Area | Requirements | Scenario |\n|---|---|---|---|\n'
      + '| example-C01 | Policy | G-01 | An example outside the inventory. |\n\n'
      + '## 14. Testing strategy\n\n| Case ID | Area | Requirements | Scenario |\n|---|---|---|---|\n'
      + '| inherited-C01 | Policy | G-01 | Retained case. |\n'
      + '| proposed-C01 | Policy | G-01 | New case. |\n\n## 15. Documentation\n';
    expect(countNewDistinctSddCases(markdown, ['inherited-C01'])).toBe(1);
    expect(countNewDistinctSddCases(markdown.replace('| proposed-C01 | Policy | G-01 | New case. |',
      '| inherited-C02 | Policy | G-01 | Another retained case. |'), ['inherited-C01', 'inherited-C02']))
      .toBe(0);
  });
});
