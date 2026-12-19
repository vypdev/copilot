import { assessSddCaseMinimum, assessSddOwner, countNewDistinctSddCases } from '../sdd_issue_contract';
import type { SddCatalogCapability } from '../sdd_catalog_compatibility';
import type { SddPlan } from '../pre_branch_sdd';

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
  it('blocks the #1140 wrong owner before publication with the correct catalog candidate', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable after a neutral Review Check',
      'The SDD needs a numeric test budget.', plan(catalog[0].id, catalog[0].specs[0]), catalog))
      .toEqual({ status: 'mismatch', candidates: [{ id: catalog[1].id, path: catalog[1].specs[0] }] });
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
      ['The issue-start-and-sdd-readiness documentation was mentioned.']).status).toBe('mismatch');
  });

  it('lets the latest explicit maintainer answer supersede a prior issue owner declaration', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      'SDD owner: guarded-pull-request-approval',
      plan(catalog[0].id, catalog[0].specs[0]), catalog,
      ['SDD owner: issue-start-and-sdd-readiness'])).toEqual({ status: 'aligned' });
  });

  it('treats a capability ID and its exact path as one explicit owner', () => {
    expect(assessSddOwner('Guarded approval may remain mergeable',
      'SDD owner: guarded-pull-request-approval\nSDD owner: specs/guarded-pull-request-approval.md',
      plan(catalog[1].id, catalog[1].specs[0]), catalog)).toEqual({ status: 'aligned' });
  });

  it('blocks an explicit owner contradiction without treating incidental SDD wording as ownership', () => {
    expect(assessSddOwner('Improve documentation', 'SDD owner: guarded-pull-request-approval',
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[1].id, path: catalog[1].specs[0] }],
    });
    expect(assessSddOwner('Guarded approval needs a new SDD', 'Write an SDD for the behavior.',
      plan(catalog[0].id, catalog[0].specs[0]), catalog).status).toBe('mismatch');
  });

  it('honors an explicit SDD path within a multi-document catalog owner', () => {
    const secondPath = 'specs/guarded-pull-request-approval-setup-and-doctor.md';
    const owner = { ...catalog[1], specs: [...catalog[1].specs, secondPath] };
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${secondPath}`,
      plan(owner.id, owner.specs[0]), [catalog[0], owner])).toEqual({
      status: 'mismatch', candidates: [{ id: owner.id, path: secondPath }],
    });
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${secondPath}`,
      plan(owner.id, secondPath), [catalog[0], owner])).toEqual({ status: 'aligned' });
    expect(assessSddOwner('Guarded approval setup', `SDD owner: ${owner.id}`,
      plan(owner.id, secondPath), [catalog[0], owner])).toEqual({ status: 'aligned' });
  });

  it('keeps weak lexical evidence and a genuine SDD gate issue on their selected owner', () => {
    expect(assessSddOwner('Improve setup', '', plan(catalog[0].id, catalog[0].specs[0]), catalog))
      .toEqual({ status: 'aligned' });
    expect(assessSddOwner('Fix pre-branch SDD readiness', '', plan(catalog[0].id, catalog[0].specs[0]), catalog))
      .toEqual({ status: 'aligned' });
  });

  it('does not accept a weaker selected owner when another owner has unique strong title evidence', () => {
    expect(assessSddOwner('Approval readiness', '',
      plan(catalog[0].id, catalog[0].specs[0]), catalog)).toEqual({
      status: 'mismatch', candidates: [{ id: catalog[1].id, path: catalog[1].specs[0] }],
    });
  });

  it('asks a maintainer when two catalog owners have equally strong behavior evidence', () => {
    const tied = [...catalog, capability('guarded-deployment-approval', 'Guarded deployment approval',
      'specs/guarded-deployment-approval.md')];
    expect(assessSddOwner('Guarded approval', '',
      plan(catalog[1].id, catalog[1].specs[0]), tied)).toEqual({ status: 'ambiguous', candidates: [
      { id: catalog[1].id, path: catalog[1].specs[0] },
      { id: tied[2].id, path: tied[2].specs[0] },
    ] });
  });

  it('reads the explicit #1140 budget but not unrelated historical counts', () => {
    expect(assessSddCaseMinimum('The SDD needs a numeric test budget of at least 12 distinct new or strengthened cases.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('The previous 174 cases ran. Five old cases failed.', [])).toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Previously, at least 12 distinct cases failed.', [])).toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('Previous 174 cases failed\nAt least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('keeps a current minimum after historical context in the same sentence', () => {
    expect(assessSddCaseMinimum('The previous run had 174 cases, but now at least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('No minimum applied previously; now at least 12 distinct new cases are required.', []))
      .toEqual({ status: 'minimum', value: 12 });
    expect(assessSddCaseMinimum('En la ejecución anterior había al menos 174 casos, pero ahora al menos 12 casos nuevos.', []))
      .toEqual({ status: 'minimum', value: 12 });
  });

  it('asks on conflicting current minima and lets a later authorized answer resolve them', () => {
    const issue = 'At least 12 distinct cases. At least 15 distinct cases.';
    expect(assessSddCaseMinimum(issue, [])).toEqual({ status: 'ambiguous' });
    expect(assessSddCaseMinimum(issue, ['At least 15 distinct new cases.'])).toEqual({ status: 'minimum', value: 15 });
    expect(assessSddCaseMinimum(issue, ['No minimum applies.'])).toEqual({ status: 'none' });
    expect(assessSddCaseMinimum('No minimum applies. At least 12 distinct cases.', [])).toEqual({ status: 'ambiguous' });
  });

  it('counts new case IDs, excluding inherited cases and duplicate rows', () => {
    const markdown = '| Case ID | Area | Requirements | Scenario |\n|---|---|---|---|\n'
      + '| inherited-C01 | Policy | G-01 | Retained case. |\n'
      + '| proposed-C01 | Policy | G-01 | New case. |\n'
      + '| proposed-C01 | Policy | G-01 | Duplicate. |';
    expect(countNewDistinctSddCases(markdown, ['inherited-C01'])).toBe(1);
  });
});
