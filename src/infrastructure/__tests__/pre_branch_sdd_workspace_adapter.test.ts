import { draftIncrementalSdd, assembleAndValidateSdd } from '../../application/usecases/sdd/pre_branch_sdd_incremental_workflow';
import { assembleSddUnits, explicitSddObligations, mergeSddInventory } from '../../domain/sdd_incremental_plan';
import fs from 'node:fs';
import { SddTrustedCatalogMissingFailure } from '../../domain/sdd_trusted_catalog_failure';
import { draftSddMarkdown } from '../../application/usecases/sdd/pre_branch_sdd_draft_workflow';
import { FindingsAgentAdapter } from '../../data/repository/ai/findings_agent_adapter';
import { sddCaseReferenceFixture, sddConsistencyFixture } from '../../testing/sdd_consistency_fixture';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { PreBranchSddWorkspaceAdapter } from '../pre_branch_sdd_workspace_adapter';
import type { SddPlan } from '../../domain/pre_branch_sdd';
import type { SddPreparedDraft } from '../../application/ports/pre_branch_sdd_ports';
import { canCreateFileSymlink } from '../../testing/file_symlink_capability';
import { portableSddCapability, writePortableSddEvidence } from '../../testing/portable_sdd_catalog_fixture';

jest.setTimeout(30_000);
const fileSymlinkIt = canCreateFileSymlink() ? it : it.skip;
const windowsIt = process.platform === 'win32' ? it : it.skip;

const plan: SddPlan = {
  action: 'update', path: 'specs/payments.md', capabilityId: 'payments',
  reason: 'The issue modifies the existing payment behavior and its acceptance contract.', questions: [],
};

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function fixture() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-sdd-workspace-test-'));
  const remote = path.join(temp, 'remote.git');
  const repo = path.join(temp, 'repo');
  const hooks = path.join(temp, 'empty-hooks');
  fs.mkdirSync(hooks);
  fs.mkdirSync(repo);
  git(temp, 'init', '--bare', remote);
  git(remote, 'config', 'core.hooksPath', hooks);
  git(repo, 'init');
  git(repo, 'config', 'core.hooksPath', hooks);
  git(repo, 'config', 'user.name', 'Test Maintainer');
  git(repo, 'config', 'user.email', 'maintainer@example.test');
  fs.mkdirSync(path.join(repo, 'specs'));
  fs.mkdirSync(path.join(repo, 'src'));
  fs.mkdirSync(path.join(repo, 'docs'));
  fs.writeFileSync(path.join(repo, 'specs/README.md'), '# Specification standard\n');
  fs.writeFileSync(path.join(repo, 'specs/_template.md'), '# Template\n');
  fs.writeFileSync(path.join(repo, 'specs/payments.md'), legacyDraft().replace('# Payment behavior', '# Existing payment contract'));
  fs.writeFileSync(path.join(repo, 'specs/CATALOG.md'), '# Catalog\n');
  fs.writeFileSync(path.join(repo, 'src/index.ts'), 'export const value = 1;\n');
  fs.writeFileSync(path.join(repo, 'src/index.test.ts'), 'export const test = true;\n');
  fs.writeFileSync(path.join(repo, 'docs/payments.mdx'), '# Payments\n');
  fs.writeFileSync(path.join(repo, 'specs/catalog.json'), `${JSON.stringify({
    version: 1,
    capabilities: [{
      id: 'payments', title: 'Payments', status: 'proposed', scope: 'Payment behavior', owner: 'Maintainers', lastVerified: '2026-09-17',
      specs: ['specs/payments.md'], workflows: [], entrypoints: ['src/index.ts'], code: ['src/index.ts'], tests: ['src/index.test.ts'], documentation: ['docs/payments.mdx'],
    }],
  }, null, 2)}\n`);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', 'initial');
  git(repo, 'branch', '-M', 'develop');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '-u', 'origin', 'develop');
  return { temp, remote, repo };
}

function draft(sddPath = plan.path, action: SddPlan['action'] = 'update'): string {
  return sddConsistencyFixture('payments-change', sddPath, action === 'update' ? 'update' : 'create');
}

function legacyDraft(): string {
  return `# Payment behavior\n\n- Status: Draft\n- Date: 2026-09-17\n- Catalog capability ID: payments\n- Owners: Maintainers\n\n## 1. Executive summary\n${'The payment behavior has a verified product contract. '.repeat(20)}\n\n## 4. Goals\n${'The new behavior preserves authorization and traceability. '.repeat(12)}\n\n## 8. Clean Architecture\n${'The domain policy is separate from application orchestration and adapters. '.repeat(12)}\n\n## 14. Testing strategy\nAt least 20 distinct cases cover success, replay, authorization, and failure.\n\n## 16. Acceptance scenarios\n${'The issue owner can verify the resulting payment contract. '.repeat(12)}\n`;
}

describe('PreBranchSddWorkspaceAdapter with a local bare remote', () => {
  let temp: string;
  let repo: string;

  beforeEach(() => { ({ temp, repo } = fixture()); });
  afterEach(() => fs.rmSync(temp, { recursive: true, force: true }));

  it('1253: rejects an unjustified budget without an issue minimum before publication', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const generic = draft().replace('Missing credentials return 401; valid credentials are accepted.',
      'Observable scenarios in the case inventory.');
    await expect(workspace.validateDraft(snapshot, plan, generic))
      .rejects.toMatchObject({ reason: 'case-budget' });
    await expect(workspace.validateDraft(snapshot, plan, draft())).resolves.toMatchObject({ baseSha: snapshot.baseSha });
  });

  it('1253 review: rejects a risk allocation that disclaims its cited scenario', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const disclaimed = draft().replace('Missing credentials return 401; valid credentials are accepted.',
      'Not applicable: Missing credentials return 401; valid credentials are accepted. These cases are unrelated to the allocated risk.');
    await expect(workspace.validateDraft(snapshot, plan, disclaimed))
      .rejects.toMatchObject({ reason: 'case-budget' });
  });

  it('1253 C251: requires risk grounding with or without an explicit case minimum', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const generic = draft().replace('Missing credentials return 401; valid credentials are accepted.',
      'Observable scenarios in the case inventory.');
    await expect(workspace.validateDraft(snapshot, plan, generic))
      .rejects.toMatchObject({ reason: 'case-budget' });
    await expect(workspace.validateDraft(snapshot, { ...plan, minimumDistinctCases: 3 }, generic))
      .rejects.toMatchObject({ reason: 'case-budget' });
    await expect(workspace.validateDraft(snapshot, { ...plan, minimumDistinctCases: 3 }, draft()))
      .resolves.toMatchObject({ baseSha: snapshot.baseSha });
  });

  it('1253 review: rejects a copied scenario explicitly called not a risk in the real workspace', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const disclaimed = draft().replace('| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
      '| payments-change-C01 | Policy | G-01 | This is not a risk: Missing credentials return 401. |');
    await expect(workspace.validateDraft(snapshot, plan, disclaimed))
      .rejects.toMatchObject({ reason: 'case-budget', diagnostic: { facts: [{ detail: 'risk-justification' }] } });
  });

  it('1253 review: accepts a risk-score scenario without treating its domain term as a disclaimer', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const scenario = 'No risk score is returned for unauthenticated requests.';
    const grounded = draft()
      .replace('| Policy | 2 | Missing credentials return 401; valid credentials are accepted. |',
        `| Policy | 2 | ${scenario} Valid credentials are accepted. |`)
      .replace('| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
        `| payments-change-C01 | Policy | G-01 | ${scenario} |`);
    await expect(workspace.validateDraft(snapshot, plan, grounded))
      .resolves.toMatchObject({ baseSha: snapshot.baseSha });
  });

  it('rejects immutable owner bytes that cannot be preserved as UTF-8', async () => {
    fs.appendFileSync(path.join(repo, plan.path), Buffer.from([0xFF]));
    git(repo, 'add', '--', plan.path);
    git(repo, 'commit', '-m', 'Store an invalid byte in the owner');
    const base = git(repo, 'rev-parse', 'HEAD');
    await expect(new PreBranchSddWorkspaceAdapter(repo).readSdd(base, plan.path))
      .rejects.toMatchObject({ name: 'SddSourceContextFailure', reason: 'unsafe-entry' });
  });

  it('verifies an exact published SDD commit at a shallow checkout boundary', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    const branch = 'feature/42-shallow';
    git(repo, 'push', 'origin', `develop:refs/heads/${branch}`);
    const commit = await workspace.publish(branch, prepared, async () => {});
    const shallow = path.join(temp, 'shallow');
    git(temp, 'clone', '--quiet', '--depth', '1', '--branch', branch,
      'file://' + path.join(temp, 'remote.git'), shallow);

    expect(git(shallow, 'rev-parse', '--is-shallow-repository')).toBe('true');
    expect(git(shallow, 'show', '-s', '--format=%P', commit)).toBe('');
    const replay = new PreBranchSddWorkspaceAdapter(shallow);
    await expect(replay.verifyPublication(branch, snapshot.baseSha, commit, plan.path)).resolves.toBe(true);
    await expect(replay.verifyPublication(branch, commit, commit, plan.path)).resolves.toBe(false);

    const merge = git(repo, 'commit-tree', `${commit}^{tree}`, '-p', snapshot.baseSha,
      '-p', commit, '-m', 'two-parent publication');
    git(repo, 'push', 'origin', `${merge}:refs/heads/${branch}`);
    await expect(replay.verifyPublication(branch, snapshot.baseSha, merge, plan.path)).resolves.toBe(false);
  });

  it('1270: verifies the recorded SDD commit after a linked branch advances beyond a shallow checkout tip', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    const branch = 'feature/42-shallow-advanced';
    git(repo, 'push', 'origin', `develop:refs/heads/${branch}`);
    const recorded = await workspace.publish(branch, prepared, async () => {});
    const advanced = git(repo, 'commit-tree', `${recorded}^{tree}`, '-p', recorded, '-m', 'Advance the linked branch');
    git(repo, 'push', 'origin', `${advanced}:refs/heads/${branch}`);
    const shallow = path.join(temp, 'shallow-advanced');
    git(temp, 'clone', '--quiet', '--depth', '1', '--branch', branch,
      'file://' + path.join(temp, 'remote.git'), shallow);
    expect(git(shallow, 'rev-parse', '--is-shallow-repository')).toBe('true');
    expect(spawnSync('git', ['cat-file', '-e', `${recorded}^{commit}`], { cwd: shallow }).status).not.toBe(0);
    const replay = new PreBranchSddWorkspaceAdapter(shallow);
    await expect(replay.verifyPublication(branch, snapshot.baseSha, recorded, plan.path)).resolves.toBe(true);
    await expect(replay.verifyPublication(branch, recorded, recorded, plan.path)).resolves.toBe(false);
  });

  it('blocks before branch creation if Git would stage different bytes from the validated artifact', async () => {
    fs.writeFileSync(path.join(repo, '.gitattributes'), plan.path + ' text eol=lf\n');
    git(repo, 'add', '--', '.gitattributes');
    git(repo, 'commit', '-m', 'Configure Git line-ending normalization');
    const base = git(repo, 'rev-parse', 'HEAD');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshotAtCommit(base);
    const crlf = draft().replace(/\n/gu, '\r\n');
    await expect(workspace.validateDraft(snapshot, plan, crlf)).rejects.toThrow('Git attributes changed the SDD or catalog bytes');
  });


  it('preserves the Domus #30 twelve-case update shape through generation, real Git publication and replay', async () => {
    const ownerPath = path.join(repo, plan.path);
    const owner = legacyDraft().trimEnd().padEnd(28_217, 'x') + '\n';
    fs.writeFileSync(ownerPath, owner);
    git(repo, 'add', '--', plan.path);
    git(repo, 'commit', '-m', 'Retain the independently owned baseline');
    git(repo, 'push', 'origin', 'develop');

    const retainedRows = new Set([1, 2, 3, 4, 5, 6, 25, 26, 27, 28, 29, 30]);
    const raw = sddCaseReferenceFixture('Twelve independently observable adoption cases.', plan.path, 'update')
      .replace(/\| Area \| Minimum distinct cases[\s\S]*?(?=\| Case ID)/u, '{{SDD_CASE_BUDGET}}\n\n')
      .replace(/^\| entry-prose-C(\d+)[^\n]*\n/gmu, (row, id: string) => retainedRows.has(Number(id)) ? row : '')
      .replace(/\| Requirement \| Cases \|[\s\S]*$/u, '{{SDD_REQUIREMENT_CASES}}\n');
    const text = raw.replace('## 8.', 'x'.repeat(10_619 - raw.length) + '\n## 8.');
    expect(text).toHaveLength(10_620);

    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const branch = 'feature/42-change';
    const execute = jest.fn().mockResolvedValueOnce(JSON.stringify({ markdown: text }));
    const agent = new FindingsAgentAdapter({ cli: { execute } });
    const configuration = { provider: 'codex', modelProvider: 'openai', model: 'test-model' } as const;

    let prepared: SddPreparedDraft | undefined;
    const rendered = await draftSddMarkdown(agent, configuration, plan, 'Twelve resolved consumer cases',
      async candidate => { prepared = await workspace.validateDraft(snapshot, plan, candidate); },
      { kind: 'pre-branch-sdd', phase: 'draft', baseSha: snapshot.baseSha });
    if (!prepared) throw new Error('Expected the SDD writer to validate the assembled candidate.');
    expect(prepared.changedPaths).toEqual([plan.path]);
    expect(prepared.markdown.startsWith(owner)).toBe(true);
    expect(prepared.validatedDraftCaseIds).toHaveLength(12);
    expect(prepared.validatedDraftCaseIds).toContain('entry-prose-C01');
    expect(rendered.match(/^\| entry-prose-C\d+ \|/gmu)).toHaveLength(12);
    expect(rendered).toContain('| Total | 12 |');
    expect(rendered).toContain('| G-01 | entry-prose-C01, entry-prose-C02, entry-prose-C03, entry-prose-C04, entry-prose-C05, entry-prose-C06 |');
    expect(rendered).toContain('| G-02 | entry-prose-C25, entry-prose-C26, entry-prose-C27, entry-prose-C28, entry-prose-C29, entry-prose-C30 |');
    expect(git(repo, 'ls-remote', '--heads', 'origin', branch)).toBe('');

    git(repo, 'push', 'origin', 'develop:refs/heads/' + branch);
    const sha = await workspace.publish(branch, prepared, async () => {});
    expect(git(repo, 'rev-parse', sha + '^')).toBe(snapshot.baseSha);
    expect(await workspace.verifyPublication(branch, snapshot.baseSha, sha, plan.path)).toBe(true);
    expect(await workspace.verifyPublication(branch, prepared.baseSha, sha, prepared.plan.path)).toBe(true);
    expect(git(repo, 'ls-remote', '--heads', 'origin', branch).split('\t')[0]).toBe(sha);
    expect(fs.readFileSync(ownerPath, 'utf8')).toBe(owner);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each(['autonomous', 'seed'] as const)('763: publishes a large %s draft on the immutable base and replays the first commit', async input => {
    const ownerPath = path.join(repo, plan.path);
    const owner = legacyDraft().trimEnd().padEnd(94_000, 'x') + '\n  \n\n';
    fs.writeFileSync(ownerPath, owner);
    git(repo, 'add', '--', plan.path);
    git(repo, 'commit', '-m', 'Retain a large owned baseline');
    git(repo, 'push', 'origin', 'develop');
    // Ten independent validity conditions yield 1,024 observable input states;
    // the row ordinal never serves as evidence that scenarios differ.
    const conditions = ['payer', 'card', 'amount', 'currency', 'merchant', 'region', 'consent', 'window', 'nonce', 'tax'];
    const sourceRows = Array.from({ length: 1024 }, (_, index) => {
      const preconditions = conditions.map((condition, bit) => `${condition} ${index & (1 << bit) ? 'valid' : 'invalid'}`).join('; ');
      return `| update-C${index + 1} | Policy | PAY-01 | Given ${preconditions}, ${index === 1023 ? 'accept' : 'deny'} payment on the selected base. |`;
    });
    expect(new Set(sourceRows.map(row => row.split(' | ')[3].replace(/\d+/gu, '#'))).size).toBe(1024);
    const scope = ['| Requirement | Behavior |', '|---|---|', '| PAY-01 | Keep the resolved payment scenarios observable. |', '',
      '| Case ID | Area | Requirements | Scenario |', '|---|---|---|---|', ...sourceRows, '',
      '| Path | Change |', '|---|---|', '| docs/payments.mdx | update |'].join('\n');
    const explicit = explicitSddObligations([scope]);
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    let prepared: SddPreparedDraft | undefined;
    const validate = async (markdown: string) => {
      prepared = await workspace.validateDraft(snapshot, plan, markdown);
    };
    const prose = (section: number) => ({ section, body: 'Document the exact resolved change and its observable outcome. '.repeat(5) });
    let delta: string;
    if (input === 'autonomous') {
      const agent = { query: async ({ prompt }: { prompt: string }) => {
        const unitId = /Return only the JSON for unit ([a-z]+-\d+)\./u.exec(prompt)![1];
        if (unitId.startsWith('inventory-')) return { unitId, requirements: [], cases: [], paths: [] };
        const sections = prompt.split('Draft the body only for these numbered sections: ')[1].split('. Return all')[0]
          .split('; ').map(heading => prose(Number(heading.split('.')[0])));
        return { unitId, sections };
      } };
      delta = await draftIncrementalSdd({ agent, configuration: { provider: 'codex', model: 'test-model' },
        plan, issueNumber: 42, baseSha: snapshot.baseSha, title: 'Payments', inputs: [scope], explicit, context: 'Use the immutable owner.',
        repositoryInventory: await workspace.readRepositoryInventory(snapshot.baseSha), validate });
    } else {
      const rows = mergeSddInventory(explicit, [], plan);
      const sections = new Map(Array.from({ length: 20 }, (_, index) => [index + 1, prose(index + 1).body]));
      delta = await assembleAndValidateSdd(assembleSddUnits('Payments', plan, rows, sections), plan, explicit, validate, true);
    }
    if (!prepared) throw new Error('Expected successful validation.');
    expect(delta.length).toBeGreaterThan(70_000);
    expect(delta).toContain('| Total | 1024 |');
    expect(delta).toContain(sourceRows[1023]);
    expect(delta).toContain('| PAY-01 | ' + Array.from({ length: 1024 }, (_, index) => 'update-C' + (index + 1)).join(', ') + ' |');
    const branch = 'feature/42-large-update';
    expect(git(repo, 'ls-remote', '--heads', 'origin', branch)).toBe('');
    git(repo, 'push', 'origin', 'develop:refs/heads/' + branch);
    const published = await workspace.publish(branch, prepared, async () => {});
    expect(await workspace.verifyPublication(branch, snapshot.baseSha, published, plan.path)).toBe(true);
    expect(await workspace.verifyPublication(branch, prepared.baseSha, published, prepared.plan.path)).toBe(true);
    expect((await workspace.readSdd(published, plan.path))?.startsWith(owner)).toBe(true);
    expect(git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', published)).toBe(plan.path);
  });

  it.each([['sdd-case-ref-C35','technical'],['sdd-case-ref-C36','shorthand'],['sdd-case-ref-C37','identity'],['sdd-case-ref-C38','replay']])('%s preserves real Git publication boundaries for %s', async (_id, scenario) => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected: SddPlan = { ...plan, action: 'companion', path: 'specs/case-reference.md' };
    const prose = scenario === 'shorthand' ? 'Cases C01 and C02 establish acceptance.'
      : 'Existing household DEL/C1 read compatibility remains separate from stronger new-setup input validation.';
    const candidate = sddCaseReferenceFixture(prose, selected.path);
    const markdown = scenario === 'identity' ? candidate.replace(/entry-prose-C01/gu, 'C01') : candidate;
    const before = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    if (scenario === 'shorthand' || scenario === 'identity') {
      await expect(workspace.validateDraft(snapshot, selected, markdown)).rejects.toMatchObject({ reason: 'case-identity' });
      expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
    } else {
      const prepared = await workspace.validateDraft(snapshot, selected, markdown);
      expect(prepared.markdown).toContain(prose); expect(prepared.markdown.match(/^\| entry-prose-C\d+ \|/gm)).toHaveLength(48);
      git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
      const sha = await workspace.publish('feature/42-change', prepared, async () => {});
      expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, sha, selected.path)).toBe(true);
      if (scenario === 'replay') expect(await workspace.verifyPublication('feature/42-change', prepared.baseSha, sha, prepared.plan.path)).toBe(true);
      expect(git(repo, 'show', sha + ':' + selected.path)).toContain(prose);
    }
    expect(fs.readFileSync(path.join(repo, plan.path), 'utf8')).toBe(before);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('accepts protocol notation in a complete %s against immutable Git evidence', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const before = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    const notation = '\nHTTP endpoint: `api/v1/session`\nMedia type: `application/json`\nURL: `assets/main.js`\nDeployment alternatives: `native/standalone`\nExample: `[illustrative](../missing.md)`\n[Actual guide](../docs/payments.mdx)\n';
    const prepared = await workspace.validateDraft(snapshot, selected, draft(selected.path, action) + notation);
    expect(prepared.markdown).toContain(notation.trim());
    expect(fs.readFileSync(path.join(repo, plan.path), 'utf8')).toBe(before);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('permits only constructive future directories in a validated %s without materializing source', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const markdown = draft(selected.path, action).replace('| docs/payments.mdx | update |', '| docs/payments.mdx | update |\n| src/new/domain/entry.ts | create |')
      + '\nFuture directory: `src/new/domain/`.\n';
    const prepared = await workspace.validateDraft(snapshot, selected, markdown);
    expect(prepared.markdown).toContain('`src/new/domain/`');
    expect(fs.existsSync(path.join(repo, 'src/new'))).toBe(false);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('still rejects a genuine missing %s citation and preserves the owner', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const before = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    await expect(workspace.validateDraft(snapshot, selected, draft(selected.path, action) + '\nFile: `src/PRIVATE.ts`.'))
      .rejects.toMatchObject({ reason: 'repository-path', diagnostic: { facts: expect.arrayContaining([
        { detail: 'path-inline-reference', section: 0, row: 1 }, { detail: 'path-reference-missing', section: 0 },
      ]) } });
    expect(fs.readFileSync(path.join(repo, plan.path), 'utf8')).toBe(before);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('never exempts a protocol-shaped Path/Change file declaration in %s', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const markdown = draft(selected.path, action).replace('| docs/payments.mdx | update |', '| docs/payments.mdx | update |\n| application/json | reference |');
    await expect(workspace.validateDraft(snapshot, selected, markdown)).rejects.toMatchObject({ reason: 'repository-path' });
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
  });

  it.each(['update', 'companion'] as const)('requires the selected %s SDD in its own path inventory before publication', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const markdown = draft(selected.path, action).replace(`| ${selected.path} | ${action === 'update' ? 'update' : 'create'} |`, '');
    await expect(workspace.validateDraft(snapshot, selected, markdown)).rejects.toMatchObject({ reason: 'repository-path' });
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
  });

  it.each(['update', 'companion'] as const)('rejects %s consistency tables still inside a code fence after an invalid closer', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const markdown = draft(selected.path, action).replace('## 14.', '```md\n```not-close\n## 14.');
    const before = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    await expect(workspace.validateDraft(snapshot, selected, markdown)).rejects.toMatchObject({ reason: 'case-identity' });
    expect(fs.readFileSync(path.join(repo, plan.path), 'utf8')).toBe(before);
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('validates %s links with queries against immutable files and explicitly proposed SDDs', async action => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/companion.md' };
    const markdown = draft(selected.path, action) + `\n[Guide](../docs/payments.mdx?view=compact#intro) and [SDD](./${path.basename(selected.path)}?draft=1)`;
    const prepared = await workspace.validateDraft(snapshot, selected, markdown);
    expect(prepared.markdown).toContain('[Guide](../docs/payments.mdx?view=compact#intro)');
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it('rejects an unsafe owning SDD path before reading external owner evidence', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const invalid = { ...snapshot, capabilities: [{ ...snapshot.capabilities[0], specs: ['../outside.md'] }] };
    await expect(workspace.validateDraft(invalid, plan, draft())).rejects.toThrow('An owning SDD path is unsafe');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it('rejects the actual native profile at its immutable revision without changing its catalog or creating a branch', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../../testing/fixtures/sdd-native-catalog/catalog.json'), 'utf8');
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), source); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'native catalog'); git(repo, 'push', 'origin', 'develop');
    const sha = git(repo, 'rev-parse', 'HEAD'); const workspace = new PreBranchSddWorkspaceAdapter(repo);
    await expect(workspace.loadSnapshot('develop')).rejects.toMatchObject({ name: 'SddCatalogCompatibilityFailure', reason: 'unsupported-profile', sourceCommit: sha });
    expect(await workspace.readSourceRevision('develop')).toBe(sha);
    expect(fs.readFileSync(path.join(repo, 'specs/catalog.json'), 'utf8')).toBe(source);
    expect(git(repo, 'status', '--porcelain')).toBe(''); expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['companion', 'new'] as const)('preserves supported raw catalog metadata during a %s round trip', async action => {
    const file = path.join(repo, 'specs/catalog.json'); const source = JSON.parse(fs.readFileSync(file, 'utf8'));
    source.projectReview = { ready: false, reviewedBy: ['maintainer'], evidence: null };
    Object.assign(source.capabilities[0], { requirements: ['REQ-001'], evidence: ['docs/payments.mdx'], blockers: ['Owner approval pending'], implementationEvidence: { code: [], tests: [], documentation: [] } });
    fs.writeFileSync(file, JSON.stringify(source)); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'retain extension metadata'); git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo); const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: 'specs/additional.md', capabilityId: action === 'new' ? 'additional' : plan.capabilityId };
    const additional = action === 'new' ? { ...snapshot.capabilities[0], id: 'additional', title: 'Additional', specs: [selected.path] } : undefined;
    const prepared = await workspace.validateDraft(snapshot, selected, draft(selected.path, selected.action), additional);
    const roundTrip = JSON.parse(prepared.catalogJson!); expect(roundTrip.projectReview).toEqual(source.projectReview);
    expect(roundTrip.capabilities[0]).toEqual({ ...source.capabilities[0], specs: action === 'companion' ? [...source.capabilities[0].specs, selected.path] : source.capabilities[0].specs });
    if (action === 'new') expect(roundTrip.capabilities[1].status).toBe('proposed');
    expect(fs.readFileSync(file, 'utf8')).toBe(JSON.stringify(source));
    expect(git(repo, 'status', '--porcelain')).toBe(''); expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it('preserves an unexpected validator failure rather than inventing a compatibility verdict', async () => {
    const policy = require('../../domain/specification_catalog_path_policy.cjs'); const failure = new Error('OPAQUE_VALIDATOR_FAILURE');
    const spy = jest.spyOn(policy, 'isSafeRelativePath').mockImplementationOnce(() => { throw failure; });
    try { await expect(new PreBranchSddWorkspaceAdapter(repo).loadSnapshot('develop')).rejects.toBe(failure); }
    finally { spy.mockRestore(); }
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it.each(['move', 'delete'] as const)('refuses to publish if the linked ref changes during the intent callback (%s)', async change => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    const branch = 'feature/42-change';
    git(repo, 'push', 'origin', 'develop:refs/heads/' + branch);
    let expected: string | undefined;
    await expect(workspace.publish(branch, prepared, async commit => {
      expected = commit;
      expect(git(repo, 'ls-remote', 'origin', 'refs/heads/' + branch)).toBe(snapshot.baseSha + '\trefs/heads/' + branch);
      if (change === 'delete') git(repo, 'push', 'origin', ':refs/heads/' + branch);
      else {
        git(repo, 'commit', '--allow-empty', '-m', 'Competing execution');
        git(repo, 'push', 'origin', 'HEAD:refs/heads/' + branch);
      }
    })).rejects.toThrow('stale info');
    expect(expected).toMatch(/^[a-f0-9]{40}$/u);
    const actual = git(repo, 'ls-remote', 'origin', 'refs/heads/' + branch);
    expect(actual).toBe(change === 'delete' ? '' : git(repo, 'rev-parse', 'HEAD') + '\trefs/heads/' + branch);
  });

  it('reads immutable objects even if the local checkout has a Git replacement ref', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const baseline = await workspace.loadSnapshot('develop');
    const original = await workspace.readSdd(baseline.baseSha, plan.path);
    fs.writeFileSync(path.join(repo, plan.path), '# Foreign owner\n');
    git(repo, 'add', plan.path); git(repo, 'commit', '-m', 'Foreign local replacement');
    git(repo, 'replace', baseline.baseSha, git(repo, 'rev-parse', 'HEAD'));
    expect(git(repo, 'show', baseline.baseSha + ':' + plan.path)).toBe('# Foreign owner');
    expect(await workspace.readSdd(baseline.baseSha, plan.path)).toBe(original);
  });

  it('withholds the Git push if persisting the exact intent fails', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    const branch = 'feature/42-change';
    git(repo, 'push', 'origin', 'develop:refs/heads/' + branch);
    await expect(workspace.publish(branch, prepared, async () => { throw new Error('Issue API unavailable'); }))
      .rejects.toThrow('Issue API unavailable');
    expect(await workspace.readSourceRevision(branch)).toBe(snapshot.baseSha);
  });

  it.each([
    ['case-identity', (s: string) => s.replace(/payments-change-C01/gu, 'payments-baseline-C01')],
    ['case-budget', (s: string) => s.replace('| Policy | 2 |', '| Policy | 1 |').replace('| Adapter | 1 |', '| Adapter | 2 |')],
    ['requirement-mapping', (s: string) => s.replace('| G-02 | payments-change-C03 |', '| G-02 | payments-change-C01 |')],
    ['repository-path', (s: string) => s.replace('docs/payments.mdx', 'docs/current-checkout-only.md')],
  ])('rejects %s in a companion without changing the baseline, publishing or retaining scratch worktrees', async (reason, mutate) => {
    fs.appendFileSync(path.join(repo, plan.path), '\npayments-baseline-C01: Missing bearer returns 401.\n');
    git(repo, 'add', plan.path);
    git(repo, 'commit', '-m', 'stable owner cases');
    git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    fs.writeFileSync(path.join(repo, 'docs/current-checkout-only.md'), '# Uncommitted file cannot prove immutable existence.');
    const before = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    await expect(workspace.validateDraft(snapshot, { ...plan, action: 'companion', path: 'specs/companion.md' }, mutate(draft('specs/companion.md', 'companion'))))
      .rejects.toMatchObject({ reason });
    expect(fs.readFileSync(path.join(repo, plan.path), 'utf8')).toBe(before);
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it.each(['update', 'companion'] as const)('validates and publishes a portable %s through the unchanged SDD-only first-commit allowlist', async action => {
    const capability = portableSddCapability();
    writePortableSddEvidence(repo, capability);
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), JSON.stringify({ version: 1, capabilities: [capability] }));
    git(repo, 'add', '-A'); git(repo, 'commit', '-m', 'portable metadata'); git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/portable-companion.md' };
    const prepared = await workspace.validateDraft(snapshot, selected, draft(selected.path, selected.action));
    const expected = action === 'update' ? [plan.path] : ['specs/CATALOG.md', 'specs/catalog.json', selected.path];
    expect(prepared.changedPaths).toEqual(expected);
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
    const sha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, sha, selected.path)).toBe(true);
    expect(git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', sha).split('\n').sort()).toEqual(expected);
    expect(git(repo, 'status', '--porcelain')).toBe('');
  }, 120_000);

  it('blocks a portable draft with missing test evidence before publication', async () => {
    const capability = portableSddCapability();
    writePortableSddEvidence(repo, capability);
    fs.rmSync(path.join(repo, capability.tests[0]));
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), JSON.stringify({ version: 1, capabilities: [capability] }));
    git(repo, 'add', '-A'); git(repo, 'commit', '-m', 'missing portable test'); git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    await expect(workspace.validateDraft(snapshot, plan, draft())).rejects.toThrow('SDD validation failed');
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/42-change')).toBe('');
  });

  it.each(['update', 'companion', 'new'] as const)('keeps a greenfield %s SDD publication truthful and within its allowed diff', async action => {
    const file = path.join(repo, 'specs/catalog.json'); const source = JSON.parse(fs.readFileSync(file, 'utf8'));
    source.review = { ready: false, blockers: ['Owner review pending'] };
    Object.assign(source.capabilities[0], { entrypoints: [], code: [], tests: [],
      readiness: { state: 'draft', implementationEvidence: 'absent', changesAllowed: false } });
    fs.rmSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(source));
    git(repo, 'add', '-A'); git(repo, 'commit', '-m', 'truthful greenfield prerequisites'); git(repo, 'push', 'origin', 'develop');
    const before = fs.readFileSync(file, 'utf8'); const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const selected = { ...plan, action, path: action === 'update' ? plan.path : 'specs/prospective.md',
      capabilityId: action === 'new' ? 'prospective' : plan.capabilityId };
    const additional = action === 'new' ? { ...snapshot.capabilities[0], id: 'prospective', title: 'Prospective', specs: [selected.path] } : undefined;
    const prepared = await workspace.validateDraft(snapshot, selected, draft(selected.path, action), additional);
    const expected = action === 'update' ? [plan.path] : ['specs/CATALOG.md', 'specs/catalog.json', selected.path];
    expect(prepared.changedPaths).toEqual(expected);
    expect(prepared.markdown).toContain('Status: Draft');
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
    const sha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, sha, selected.path)).toBe(true);
    const published = JSON.parse(git(repo, 'show', sha + ':specs/catalog.json'));
    expect(published.review).toEqual(source.review);
    expect(published.capabilities[0]).toEqual({ ...source.capabilities[0],
      specs: action === 'companion' ? [...source.capabilities[0].specs, selected.path] : source.capabilities[0].specs });
    if (action === 'new') expect(published.capabilities[1]).toMatchObject({ status: 'proposed', entrypoints: [], code: [], tests: [] });
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(repo, 'src'))).toBe(false);
    expect(git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', sha).split('\n').sort()).toEqual(expected);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });

  it('validates a table-only owner update with the real scratch-worktree and catalog boundary', async () => {
    const owner = legacyDraft().replace('At least 20 distinct cases cover success, replay, authorization, and failure.',
      '| Area | Minimum cases | Risks |\n|---|---:|---|\n| Policy | 12 | Authority |\n| Adapter | 8 | Publication |\n| Total | 20 | Distinct |');
    fs.writeFileSync(path.join(repo, plan.path), owner);
    git(repo, 'add', plan.path);
    git(repo, 'commit', '-m', 'canonical table owner');
    git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft().replace('# Payment behavior', '# Proposed extension'));
    expect(prepared.markdown.startsWith(owner.trimEnd())).toBe(true);
    expect(prepared.markdown).toContain('### 14. Testing strategy');
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('reads the owning catalog at an immutable commit without checking out or changing current files', async () => {
    const original = git(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), '{"version":2,"capabilities":[]}\n');
    git(repo, 'add', 'specs/catalog.json'); git(repo, 'commit', '-m', 'later catalog');
    const current = git(repo, 'rev-parse', 'HEAD');
    const snapshot = await new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(original);
    expect(snapshot.baseSha).toBe(original);
    expect(snapshot.capabilities.map(capability => capability.id)).toEqual(['payments']);
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(current);
    expect(fs.readFileSync(path.join(repo, 'specs/catalog.json'), 'utf8')).toContain('"version":2');
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('rejects a non-SHA publication identifier before reading Git objects', async () => {
    await expect(new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit('develop:specs/catalog.json')).rejects.toThrow('invalid commit SHA');
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('reads only safe SDD paths from the selected base commit', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    expect(await workspace.readSdd(snapshot.baseSha, plan.path)).toContain('Existing payment contract');
    expect(await workspace.readSdd(snapshot.baseSha, 'specs/missing.md')).toBeUndefined();
    await expect(workspace.readSdd(snapshot.baseSha, '../outside.md')).rejects.toThrow('outside the specification boundary');
  });

  it('distinguishes an unavailable Git object from an absent SDD', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const absentCommit = 'a'.repeat(40);
    await expect(workspace.readSdd(absentCommit, plan.path)).rejects.toMatchObject({
      name: 'SddSourceContextFailure', reason: 'object-unavailable',
      source: { kind: 'pre-branch-sdd', phase: 'draft', baseSha: absentCommit },
    });
  });

  fileSymlinkIt('distinguishes an unsafe SDD from an absent SDD', async () => {
    fs.symlinkSync('payments.md', path.join(repo, 'specs/unsafe.md'), 'file');
    git(repo, 'add', '--', 'specs/unsafe.md');
    git(repo, 'commit', '-m', 'Add a tracked symlink');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    await expect(workspace.readSdd(git(repo, 'rev-parse', 'HEAD'), 'specs/unsafe.md'))
      .rejects.toMatchObject({ name: 'SddSourceContextFailure', reason: 'unsafe-entry' });
  });

  it('rejects a malformed repository catalog before asking an agent to draft', async () => {
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), '{"version":2,"capabilities":[]}\n');
    git(repo, 'add', 'specs/catalog.json');
    git(repo, 'commit', '-m', 'invalid catalog');
    git(repo, 'push', 'origin', 'develop');
    await expect(new PreBranchSddWorkspaceAdapter(repo).loadSnapshot('develop')).rejects.toMatchObject({ name: 'SddCatalogCompatibilityFailure', reason: 'invalid-document', sourceCommit: expect.stringMatching(/^[a-f0-9]{40}$/u) });
  });

  it('validates before branch creation and makes the SDD the only first branch change', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    expect(prepared.markdown.startsWith(git(repo, 'show', `${snapshot.baseSha}:${plan.path}`))).toBe(true);
    expect(prepared.markdown).toContain('## Payment behavior');
    expect(prepared.changedPaths).toEqual(['specs/payments.md']);
    expect(git(repo, 'branch', '--list', 'feature/42-change')).toBe('');
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');

    const commitSha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, commitSha, plan.path)).toBe(true);
    expect(await workspace.verifyPublication('feature/42-change', prepared.baseSha, commitSha, prepared.plan.path)).toBe(true);
    expect(git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', commitSha)).toBe(plan.path);
    expect(git(repo, 'rev-parse', `${commitSha}^`)).toBe(snapshot.baseSha);
  });

  it('preserves canonical owner bytes when the scratch checkout converts line endings', async () => {
    git(repo, 'config', 'core.autocrlf', 'true');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const owner = git(repo, 'show', `${snapshot.baseSha}:${plan.path}`);
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    expect(prepared.markdown.startsWith(owner)).toBe(true);
    expect(prepared.markdown).not.toContain('\r');
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
    const sha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, sha, plan.path)).toBe(true);
  });

  it('publishes the validated SDD without running or changing inherited contributor hooks', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
    const hooks = git(repo, 'config', 'core.hooksPath');
    const hook = path.join(hooks, 'pre-commit');
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });

    const commitSha = await workspace.publish('feature/42-change', prepared, async () => {});

    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, commitSha, plan.path)).toBe(true);
    expect(git(repo, 'config', 'core.hooksPath')).toBe(hooks);
    expect(fs.readFileSync(hook, 'utf8')).toBe('#!/bin/sh\nexit 1\n');
  });

  it('retains the complete previous owner when an agent drafts only a narrower feature contract', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const previous = fs.readFileSync(path.join(repo, plan.path), 'utf8');
    const narrower = draft().replace('# Payment behavior', '# Read-only status').replace('20 distinct cases', '4 distinct cases');
    const prepared = await workspace.validateDraft(snapshot, plan, narrower);
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');

    const commitSha = await workspace.publish('feature/42-change', prepared, async () => {});
    const published = git(repo, 'show', `${commitSha}:${plan.path}`);

    expect(published.startsWith(previous.trimEnd())).toBe(true);
    expect(published).toContain('20 distinct cases');
    expect(published).toContain('| **Total** | **3** |');
    expect(published).toContain('## Read-only status');
  });

  it('retains an existing branch with unrelated commits and blocks an SDD first-commit rewrite', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    git(repo, 'checkout', '-b', 'feature/42-change');
    fs.writeFileSync(path.join(repo, 'src/index.ts'), 'export const value = 2;\n');
    git(repo, 'add', 'src/index.ts');
    git(repo, 'commit', '-m', 'unrelated code');
    git(repo, 'push', 'origin', 'feature/42-change');
    await expect(workspace.publish('feature/42-change', prepared, async () => {})).rejects.toThrow('already contains commits');
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, git(repo, 'rev-parse', 'HEAD'), plan.path)).toBe(false);
  });

  it('rejects a draft whose selected SDD path is already owned by another action', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    await expect(workspace.validateDraft(snapshot, { ...plan, action: 'companion' }, draft()))
      .rejects.toThrow('SDD owner changed since analysis');
  });

  it('rejects an unrelated SDD commit even if its parent and changed path match', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');
    git(repo, 'checkout', '-b', 'unrelated', snapshot.baseSha);
    fs.writeFileSync(path.join(repo, plan.path), draft());
    git(repo, 'add', '--', plan.path);
    git(repo, 'commit', '-m', 'unrelated SDD');
    const unrelatedSha = git(repo, 'rev-parse', 'HEAD');
    expect(await workspace.verifyPublication('feature/42-change', snapshot.baseSha, unrelatedSha, plan.path)).toBe(false);
  });

  it('adds a companion SDD and its generated catalog as the only first-commit files', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const companion: SddPlan = { ...plan, action: 'companion', path: 'specs/payments-extension.md' };
    const prepared = await workspace.validateDraft(snapshot, companion, draft(companion.path, companion.action));
    expect(prepared.changedPaths).toEqual(['specs/CATALOG.md', 'specs/catalog.json', companion.path]);
    expect(JSON.parse(prepared.catalogJson!).capabilities[0].specs).toEqual([plan.path, companion.path]);
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');

    const commitSha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', commitSha).split('\n').sort()).toEqual(prepared.changedPaths);
    expect(await workspace.verifyPublication('feature/42-change', prepared.baseSha, commitSha, prepared.plan.path)).toBe(true);
  });

  windowsIt('does not replace a competing new SDD created at the atomic link boundary', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const companion: SddPlan = { ...plan, action: 'companion', path: 'specs/payments-extension.md' };
    const nativeLink = fs.linkSync;
    let temporary = '';
    let detachedRoot = '';
    let competingBytes = '';
    const link = jest.spyOn(fs, 'linkSync').mockImplementation((source, destination) => {
      temporary = String(source);
      detachedRoot = path.dirname(path.dirname(temporary));
      fs.writeFileSync(destination, 'competing SDD bytes', { flag: 'wx' });
      try { nativeLink(source, destination); } finally {
        competingBytes = fs.readFileSync(destination, 'utf8');
      }
    });
    try {
      await expect(workspace.validateDraft(snapshot, companion, draft(companion.path, companion.action))).rejects.toThrow('already occupied');
    } finally {
      link.mockRestore();
    }
    expect(competingBytes).toBe('competing SDD bytes');
    expect(temporary).not.toBe('');
    expect(fs.existsSync(temporary)).toBe(false);
    expect(fs.existsSync(detachedRoot)).toBe(false);
    expect(git(repo, 'branch', '--list', 'feature/42-change')).toBe('');
  });

  it('registers a new proposed capability and recovers its validated first commit', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const proposal: SddPlan = { ...plan, action: 'new', path: 'specs/invoicing.md', capabilityId: 'invoicing' };
    const capability = {
      ...snapshot.capabilities[0], id: 'invoicing', title: 'Invoicing', status: 'proposed' as const,
      scope: 'Invoice behavior', specs: [proposal.path],
    };
    const prepared = await workspace.validateDraft(snapshot, proposal, draft(proposal.path, proposal.action), capability);
    expect(prepared.changedPaths).toEqual(['specs/CATALOG.md', 'specs/catalog.json', proposal.path]);
    git(repo, 'push', 'origin', 'develop:refs/heads/feature/42-change');

    const commitSha = await workspace.publish('feature/42-change', prepared, async () => {});
    expect(await workspace.verifyPublication('feature/42-change', prepared.baseSha, commitSha, prepared.plan.path)).toBe(true);
    expect(JSON.parse(git(repo, 'show', `${commitSha}:specs/catalog.json`)).capabilities).toHaveLength(2);
  });

  it('rejects an invalid proposed catalog owner before creating a branch', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const proposal: SddPlan = { ...plan, action: 'new', path: 'specs/invoicing.md', capabilityId: 'invoicing' };
    await expect(workspace.validateDraft(snapshot, proposal, draft(proposal.path, proposal.action))).rejects.toThrow('proposed catalog capability');
    expect(git(repo, 'branch', '--list', 'feature/42-change')).toBe('');
  });

  it('rejects a foreign first commit in place of the exact prepared commit even with forged bot metadata', async () => {
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const prepared = await workspace.validateDraft(snapshot, plan, draft());
    const branch = 'feature/42-change';
    git(repo, 'push', 'origin', 'develop:refs/heads/' + branch);
    let expected = '';
    await expect(workspace.publish(branch, prepared, async commit => {
      expected = commit;
      throw new Error('Interrupted before push');
    })).rejects.toThrow('Interrupted before push');
    fs.writeFileSync(path.join(repo, plan.path), prepared.markdown + '\nForeign bytes\n');
    git(repo, 'add', '--', plan.path);
    git(repo, '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-m', `docs(sdd): specify issue contract in ${plan.path}`);
    git(repo, 'push', 'origin', 'HEAD:refs/heads/' + branch);
    expect(await workspace.verifyPublication(branch, snapshot.baseSha, expected, plan.path)).toBe(false);
  });

  fileSymlinkIt('rejects a symlinked generated catalog before writing metadata', async () => {
    const external = path.join(temp, 'outside-catalog.md');
    fs.copyFileSync(path.join(repo, 'specs/CATALOG.md'), external);
    fs.rmSync(path.join(repo, 'specs/CATALOG.md'));
    fs.symlinkSync(external, path.join(repo, 'specs/CATALOG.md'));
    git(repo, 'add', 'specs/CATALOG.md');
    git(repo, 'commit', '-m', 'symlinked catalog');
    git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    const companion: SddPlan = { ...plan, action: 'companion', path: 'specs/payments-extension.md' };
    await expect(workspace.validateDraft(snapshot, companion, draft(companion.path, companion.action))).rejects.toThrow('not a regular file');
    expect(fs.readFileSync(external, 'utf8')).toBe('# Catalog\n');
  });

  fileSymlinkIt('rejects a symlinked owning SDD before writing to its target', async () => {
    const external = path.join(temp, 'outside.md');
    fs.writeFileSync(external, '# Protected external file\n');
    fs.rmSync(path.join(repo, 'specs/payments.md'));
    fs.symlinkSync(external, path.join(repo, 'specs/payments.md'));
    git(repo, 'add', 'specs/payments.md');
    git(repo, 'commit', '-m', 'symlinked specification');
    git(repo, 'push', 'origin', 'develop');
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    const snapshot = await workspace.loadSnapshot('develop');
    await expect(workspace.validateDraft(snapshot, plan, draft())).rejects.toThrow('not a regular file');
    expect(fs.readFileSync(external, 'utf8')).toBe('# Protected external file\n');
  });
});

describe('missing catalog at a trusted immutable commit (#808)', () => {
  let temp: string;
  let repo: string;
  beforeEach(() => { ({ temp, repo } = fixture()); });
  afterEach(() => fs.rmSync(temp, { recursive: true, force: true }));
  const commit = () => {
    git(repo, 'add', '-A'); git(repo, 'commit', '-m', 'Owned prerequisite change');
    return git(repo, 'rev-parse', 'HEAD');
  };
  it('proves catalog absence at an existing source commit', async () => {
    fs.unlinkSync(path.join(repo, 'specs/catalog.json')); const sha = commit();
    await expect(new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha))
      .rejects.toMatchObject({ name: 'SddTrustedCatalogMissingFailure', sourceCommit: sha });
  });
  it('ignores an unreviewed candidate copy and recovers only at its new commit', async () => {
    const file = path.join(repo, 'specs/catalog.json'); const catalog = fs.readFileSync(file, 'utf8');
    fs.unlinkSync(file); const missing = commit(); fs.writeFileSync(file, catalog);
    const workspace = new PreBranchSddWorkspaceAdapter(repo);
    await expect(workspace.loadSnapshotAtCommit(missing)).rejects.toBeInstanceOf(SddTrustedCatalogMissingFailure);
    const reviewed = commit(); expect((await workspace.loadSnapshotAtCommit(reviewed)).baseSha).toBe(reviewed);
    await expect(workspace.loadSnapshotAtCommit(missing)).rejects.toBeInstanceOf(SddTrustedCatalogMissingFailure);
  });
  it('uses a regular committed catalog despite a malformed working-tree copy', async () => {
    const sha = git(repo, 'rev-parse', 'HEAD'); fs.writeFileSync(path.join(repo, 'specs/catalog.json'), '{');
    const loaded = await new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha);
    expect(loaded.baseSha).toBe(sha); expect(loaded.capabilities[0].id).toBe('payments');
  });
  it('keeps malformed existing catalog precedence over a missing template', async () => {
    fs.writeFileSync(path.join(repo, 'specs/catalog.json'), '{'); fs.unlinkSync(path.join(repo, 'specs/_template.md'));
    const sha = commit();
    await expect(new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha))
      .rejects.toMatchObject({ name: 'SddCatalogCompatibilityFailure', reason: 'invalid-json', sourceCommit: sha });
  });
  it.each(['specs/_template.md', 'specs/README.md'])('does not report a missing catalog for an absent %s', async file => {
    fs.unlinkSync(path.join(repo, file)); const sha = commit();
    const error = await new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha).catch(error => error);
    expect(error).toMatchObject({ message: expect.any(String), code: 128 }); expect(error).not.toBeInstanceOf(SddTrustedCatalogMissingFailure);
    expect(error.code).toBe(128);
  });
  it.each(['unknown', 'tree', 'blob'] as const)('does not misclassify the %s Git object as confirmed catalog absence', async kind => {
    const sha = kind === 'unknown' ? '0'.repeat(40) : git(repo, 'rev-parse', kind === 'tree' ? 'HEAD^{tree}' : 'HEAD:specs/catalog.json');
    const error = await new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha).catch(error => error);
    expect(error).toMatchObject({ message: expect.any(String), code: 128 }); expect(error).not.toBeInstanceOf(SddTrustedCatalogMissingFailure);
    expect(error.code).toBe(128);
  });
  it('keeps a catalog directory distinct from confirmed path absence', async () => {
    const file = path.join(repo, 'specs/catalog.json'); fs.unlinkSync(file); fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'candidate.json'), '{}'); const sha = commit();
    const error = await new PreBranchSddWorkspaceAdapter(repo).loadSnapshotAtCommit(sha).catch(error => error);
    expect(error).toMatchObject({ name: 'SddCatalogCompatibilityFailure', reason: 'invalid-json', sourceCommit: sha });
  });
});
