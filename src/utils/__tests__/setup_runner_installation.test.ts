import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { dump, load } from 'js-yaml';
import { createDefaultSetupConfiguration } from '../../application/policies/setup_configuration_defaults';
import { selectSetupRunnerMode } from '../../application/policies/setup_runner_policy';
import { renderSetupWorkflowUpgrade } from '../setup_workflow_upgrade';
import { inspectSetupInstallation, compatibleSetupRunnerSnapshot, renderSetupRunnerSnapshot, SETUP_RUNNER_SNAPSHOT } from '../setup_installation_review';
import { compareSetupWorkflows, copySetupFiles, ensureGitHubDirs } from '../setup_files';
import { redactSensitiveText } from '../../domain/security/sensitive_text';
import { SetupBatchWorkspaceAdapter } from '../../infrastructure/setup_batch_workspace_adapter';

const packageRoot = resolve(__dirname, '../../..');
const configuration = () => ({ ...createDefaultSetupConfiguration(), runners: {
  ...selectSetupRunnerMode('manual-self-hosted'), group: 'vypdev', labels: ['self-hosted', 'codex', 'Linux'],
} });
const workflow = (jobs: string) => `name: fixture\non: workflow_dispatch\njobs:\n${jobs}`;
const single = (runner: string) => workflow(`  copilot-issues:\n    runs-on: ${runner}\n    steps:\n      - run: echo fixture\n`);
const parsed = (value: string) => load(value) as { jobs: Record<string, { 'runs-on': unknown; steps: unknown[] }> };

describe('explicit routing preserves job contracts', () => {
  test('new consumer agent jobs use the selected group and labels', () => {
    const rendered = renderSetupWorkflowUpgrade(single('ubuntu-latest'), undefined, { file: 'copilot_issue.yml', runners: configuration().runners });
    expect(parsed(rendered).jobs['copilot-issues']['runs-on']).toEqual({ group: 'vypdev', labels: ['self-hosted', 'codex', 'Linux'] });
    expect(parsed(rendered).jobs['copilot-issues'].steps).toEqual([{ run: 'echo fixture' }]);
  });
  test('explicit replacement wins over old static routing', () => {
    const result = renderSetupWorkflowUpgrade(single('ubuntu-latest'), single('[self-hosted, old, Linux]'), { file: 'copilot_issue.yml', runners: configuration().runners });
    expect(parsed(result).jobs['copilot-issues']['runs-on']).toEqual({ group: 'vypdev', labels: ['self-hosted', 'codex', 'Linux'] });
  });
  test('retention keeps the installed route', () => {
    const result = renderSetupWorkflowUpgrade(single('ubuntu-latest'), single('[self-hosted, old, Linux]'), { file: 'copilot_issue.yml' });
    expect(parsed(result).jobs['copilot-issues']['runs-on']).toEqual(['self-hosted', 'old', 'Linux']);
  });
  test('hosted replacement is explicit', () => {
    const result = renderSetupWorkflowUpgrade(single('ubuntu-latest'), single('[self-hosted, old, Linux]'), { file: 'copilot_issue.yml', runners: selectSetupRunnerMode('hosted') });
    expect(parsed(result).jobs['copilot-issues']['runs-on']).toBe('ubuntu-latest');
  });
  test.each(['copilot_pull_request_approval.yml', 'copilot_pull_request_merge_queue.yml', 'release_workflow.yml'])('protects template-specific isolation in %s', file => {
    const template = readFileSync(join(packageRoot, 'setup/workflows', file), 'utf8');
    const rendered = renderSetupWorkflowUpgrade(template, undefined, { file, runners: { ...configuration().runners, validation: 'agent' } });
    const jobs = parsed(rendered).jobs;
    const key = file === 'release_workflow.yml' ? 'publish' : Object.keys(jobs)[0];
    expect(jobs[key]['runs-on']).toBe('ubuntu-latest');
  });
  test('unknown jobs are never selected by a global replacement', () => {
    const template = workflow('  custom:\n    runs-on: ubuntu-latest\n');
    expect(renderSetupWorkflowUpgrade(template, undefined, { file: 'custom.yml', runners: configuration().runners })).toBe(template);
  });
  test('source root-local jobs retain complete content', () => {
    const source = single('[self-hosted, native, Linux]').replace('run: echo fixture', 'uses: ./\n        with: {single-action: check_branch_sync_action}');
    expect(renderSetupWorkflowUpgrade(single('ubuntu-latest'), source, { file: 'copilot_issue.yml', runners: selectSetupRunnerMode('hosted') })).toBe(source);
  });
  test('invalid selection fails before rendering YAML', () => expect(() => renderSetupWorkflowUpgrade(single('ubuntu-latest'), undefined,
    { file: 'copilot_issue.yml', runners: { ...configuration().runners, labels: ['${{ secrets.PAT }}'] } })).toThrow('Runner configuration'));
});

describe('installation parity and reviewed migration', () => {
  let root: string;
  const write = (path: string, content: string) => { const absolute = join(root, path); mkdirSync(dirname(absolute), { recursive: true }); writeFileSync(absolute, content); };
  const observerPath = '.github/workflows/copilot_pull_request_approval.yml';
  const producerPath = '.github/workflows/copilot_bugbot_verification_producer.yml';
  const sourceObserver = () => readFileSync(join(packageRoot, 'setup/source-workflows/copilot_pull_request_approval.yml'), 'utf8');
  const sourceWithAdmission = (change: (job: Record<string, unknown>) => void) => {
    const workflow = load(sourceObserver()) as { jobs: Record<string, Record<string, unknown>> };
    change(workflow.jobs['observe-approval-enforced']);
    return dump(workflow);
  };
  const blockedSourceObserver = (content: string) => {
    write(observerPath, content);
    const config = createDefaultSetupConfiguration();
    const review = inspectSetupInstallation(root, config);
    expect(review.blockers).toEqual([expect.stringContaining(observerPath)]);
    expect(review.blockers[0]).toContain(producerPath);
    expect(review.blockers[0]).toContain('protected source workflow route');
    expect(review.changes.some(change => change.path === producerPath)).toBe(false);
    expect(() => copySetupFiles(root, undefined, config.features, { setupConfiguration: config })).toThrow('protected source workflow route');
    expect(readFileSync(join(root, observerPath), 'utf8')).toBe(content);
    expect(existsSync(join(root, producerPath))).toBe(false);
    return review;
  };
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'copilot-runner-parity-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  test('SOG-C01 stale source observer blocks preview and Apply before producer installation', () => {
    const stale = sourceObserver().replace("'CI Check', 'Copilot - Bugbot Verification Producer'", "'CI Check'");
    expect(stale).not.toBe(sourceObserver());
    blockedSourceObserver(stale);
  });
  test('SOG-C02 producer name without enforced admission cannot pass source review', () => {
    const incomplete = sourceObserver().replace(/ {2}observe-approval-enforced:[\s\S]*$/u, '');
    expect(incomplete).toContain('Copilot - Bugbot Verification Producer');
    blockedSourceObserver(incomplete);
    const bypassed = sourceObserver().replace(/^ {4}if: \$\{\{ github\.event_name == 'workflow_run'.*$/mu, '    if: ${{ true }}');
    expect(bypassed).not.toBe(sourceObserver());
    blockedSourceObserver(bypassed);
    const dependent = sourceObserver().replace('  observe-approval-enforced:\n', '  observe-approval-enforced:\n    needs: observe-approval\n');
    blockedSourceObserver(dependent);
    blockedSourceObserver(sourceWithAdmission(job => { job.steps = null; }));
    blockedSourceObserver(sourceWithAdmission(job => { job.steps = [{ run: 'echo missing admission' }]; }));
  });
  test('SOG-C03 current source observer is preserved while missing producer is proposed', () => {
    const current = readFileSync(join(packageRoot, observerPath), 'utf8'); write(observerPath, current);
    const config = createDefaultSetupConfiguration(); const review = inspectSetupInstallation(root, config);
    expect(review.blockers).toEqual([]);
    expect(review.changes.some(change => change.path === observerPath)).toBe(false);
    expect(review.changes).toContainEqual(expect.objectContaining({ path: producerPath, before: null }));
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config });
    expect(readFileSync(join(root, observerPath), 'utf8')).toBe(current);
    expect(existsSync(join(root, producerPath))).toBe(true);
  });
  test('a universal workflow_run branch filter preserves the producer wakeup', () => {
    const universal = sourceObserver().replace('    types: [completed]\n', "    types: [completed]\n    branches: ['**']\n");
    write(observerPath, universal);
    const review = inspectSetupInstallation(root, createDefaultSetupConfiguration());
    expect(review.blockers).toEqual([]);
    expect(review.changes.some(change => change.path === producerPath)).toBe(true);
    expect(review.changes.some(change => change.path === observerPath)).toBe(false);
  });
  test('SOG-C04 consumer approval off still installs producer and observer together', () => {
    const config = createDefaultSetupConfiguration(); expect(config.pullRequestApproval.mode).toBe('off');
    const review = inspectSetupInstallation(root, config);
    expect(review.blockers).toEqual([]);
    expect(review.changes.map(change => change.path)).toEqual(expect.arrayContaining([producerPath, observerPath]));
    ensureGitHubDirs(root);
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config });
    expect(existsSync(join(root, producerPath))).toBe(true);
    expect(existsSync(join(root, observerPath))).toBe(true);
  });
  test('SOG-C05 disabled pull-request support selects neither workflow', () => {
    const config = createDefaultSetupConfiguration(); config.features.pullRequests = false;
    const review = inspectSetupInstallation(root, config);
    expect(review.changes.some(change => [producerPath, observerPath].includes(change.path))).toBe(false);
    ensureGitHubDirs(root);
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config });
    expect(existsSync(join(root, producerPath))).toBe(false);
    expect(existsSync(join(root, observerPath))).toBe(false);
  });
  test('SOG-C06 malformed YAML and comment-only producer names fail closed without content disclosure', () => {
    const sourceAction = single('[self-hosted, native, Linux]').replace('run: echo fixture', 'uses: ./\n        with: {single-action: check_branch_sync_action}');
    write('.github/workflows/copilot_issue.yml', sourceAction);
    const malformed = sourceObserver().replace('types: [completed]', 'types: [completed');
    const malformedReview = blockedSourceObserver(malformed);
    expect(JSON.stringify(malformedReview)).not.toContain('types: [completed');
    const decoy = sourceObserver().replace("'CI Check', 'Copilot - Bugbot Verification Producer'", "'CI Check'")
      + '\n# Copilot - Bugbot Verification Producer is only a comment.\n';
    const decoyReview = blockedSourceObserver(decoy);
    expect(JSON.stringify(decoyReview)).not.toContain('only a comment');
    const filtered = sourceObserver().replace('    types: [completed]\n', '    types: [completed]\n    branches: [feature]\n');
    blockedSourceObserver(filtered);
    const excluded = sourceObserver().replace('    types: [completed]\n', "    types: [completed]\n    branches: ['**', '!master']\n");
    blockedSourceObserver(excluded);
    blockedSourceObserver(`${sourceObserver()}\n---\nname: second document\n`);
  });
  test('incomplete or ambiguous trusted setup templates block the producer proposal', () => {
    write(observerPath, sourceObserver());
    const config = createDefaultSetupConfiguration();
    const distributed = readFileSync(join(packageRoot, 'setup/workflows/copilot_pull_request_approval.yml'), 'utf8');
    const producer = readFileSync(join(packageRoot, 'setup/workflows/copilot_bugbot_verification_producer.yml'), 'utf8');
    for (const [name, trusted, consumer] of [
      ['missing-source', undefined, distributed],
      ['missing-consumer', sourceObserver(), undefined],
      ['ambiguous-source', `${sourceObserver()}\n---\nname: second document\n`, distributed],
      ['ambiguous-consumer', sourceObserver(), `${distributed}\n---\nname: second document\n`],
    ] as const) {
      const setup = join(root, name); mkdirSync(join(setup, 'workflows'), { recursive: true });
      writeFileSync(join(setup, 'workflows', 'copilot_bugbot_verification_producer.yml'), producer);
      if (consumer !== undefined) writeFileSync(join(setup, 'workflows', 'copilot_pull_request_approval.yml'), consumer);
      if (trusted !== undefined) { mkdirSync(join(setup, 'source-workflows')); writeFileSync(join(setup, 'source-workflows', 'copilot_pull_request_approval.yml'), trusted); }
      const review = inspectSetupInstallation(root, config, setup);
      expect(review.blockers[0]).toContain(observerPath);
      expect(review.blockers[0]).toContain(producerPath);
      expect(review.changes.some(change => change.path === producerPath)).toBe(false);
      expect(JSON.stringify(review)).not.toContain('second document');
    }
  });
  test('reviews and applies the same retained runner for compact reusable comment jobs', () => {
    const legacy = single('[self-hosted, reviewed, Linux]').replace('run: echo fixture', 'uses: vypdev/copilot@v3');
    write('.github/workflows/copilot_issue_comment.yml', legacy);
    const config = { ...createDefaultSetupConfiguration(), runners: selectSetupRunnerMode('retain') };
    const review = inspectSetupInstallation(root, config);
    expect(review.jobs.find(job => job.file === 'copilot_issue_comment.yml')).toMatchObject({ role: 'agent', runsOn: ['self-hosted', 'reviewed', 'Linux'], retained: true });
    const expected = review.changes.find(change => change.path === '.github/workflows/copilot_issue_comment.yml')!.after;
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config, updateExistingWorkflows: true, approvedWorkflowFiles: ['copilot_issue_comment.yml'] });
    expect(readFileSync(join(root, '.github/workflows/copilot_issue_comment.yml'), 'utf8')).toBe(expected);
  });
  test('an incomplete template package still inventories native YAML files without inventing managed assets', () => {
    const setup = join(root, 'empty-setup'); mkdirSync(setup);
    write('.github/workflows/native.yaml', workflow('  native:\n    runs-on: ubuntu-latest\n'));
    write('.github/workflows/README.md', 'not a workflow');
    const review = inspectSetupInstallation(root, createDefaultSetupConfiguration(), setup);
    expect(review.jobs).toMatchObject([{ file: 'native.yaml', job: 'native', retained: true }]);
    expect(review.assets.filter(asset => asset.path.startsWith('.github/workflows/'))).toEqual([
      { path: '.github/workflows/native.yaml', enabled: true, status: 'customized' },
    ]);
  });
  test('template YAML extensions are supported and unrelated package files are excluded', () => {
    const setup = join(root, 'yaml-setup'); mkdirSync(join(setup, 'workflows'), { recursive: true });
    writeFileSync(join(setup, 'workflows/custom.yaml'), workflow('  custom:\n    runs-on: ubuntu-latest\n'));
    writeFileSync(join(setup, 'workflows/README.md'), 'not a workflow');
    const review = inspectSetupInstallation(root, createDefaultSetupConfiguration(), setup);
    expect(review.changes.map(change => change.path)).toEqual(['.github/actions/copilot-verification-setup/action.yml', '.github/workflows/custom.yaml']);
    expect(review.jobs).toHaveLength(1);
  });
  test('legacy configurations retain customized managed routing and a compatible existing snapshot', () => {
    const setup = join(root, 'legacy-setup'); mkdirSync(join(setup, 'workflows'), { recursive: true });
    writeFileSync(join(setup, 'workflows/copilot_issue.yml'), single('ubuntu-latest'));
    write('.github/workflows/copilot_issue.yml', renderSetupWorkflowUpgrade(single('ubuntu-latest'), single('[self-hosted, legacy, Linux]'), { file: 'copilot_issue.yml' }));
    const snapshot = renderSetupRunnerSnapshot(configuration())!; write(SETUP_RUNNER_SNAPSHOT, snapshot);
    const legacy = createDefaultSetupConfiguration(); delete legacy.runners;
    const review = inspectSetupInstallation(root, legacy, setup);
    expect(review.assets.find(asset => asset.path === '.github/workflows/copilot_issue.yml')?.status).toBe('customized');
    expect(review.assets.find(asset => asset.path === SETUP_RUNNER_SNAPSHOT)?.status).toBe('shared');
    expect(review.jobs[0]).toMatchObject({ runsOn: ['self-hosted', 'legacy', 'Linux'], retained: true });
    expect(review.changes).toEqual([expect.objectContaining({ path: '.github/actions/copilot-verification-setup/action.yml', before: null })]); expect(readFileSync(join(root, SETUP_RUNNER_SNAPSHOT), 'utf8')).toBe(snapshot);
  });
  test('an explicit hosted replacement reviews a compatible old self-hosted snapshot without changing it', () => {
    const before = renderSetupRunnerSnapshot(configuration())!; write(SETUP_RUNNER_SNAPSHOT, before);
    const config = { ...createDefaultSetupConfiguration(), runners: selectSetupRunnerMode('hosted') };
    const review = inspectSetupInstallation(root, config);
    expect(review.assets.find(asset => asset.path === SETUP_RUNNER_SNAPSHOT)?.status).toBe('customized');
    expect(review.changes.find(change => change.path === SETUP_RUNNER_SNAPSHOT)).toEqual({ path: SETUP_RUNNER_SNAPSHOT,
      before, after: renderSetupRunnerSnapshot(config) });
    expect(review.blockers).toEqual([]); expect(readFileSync(join(root, SETUP_RUNNER_SNAPSHOT), 'utf8')).toBe(before);
  });
  test('an unrelated root action does not suppress consumer workflow upgrades', () => {
    const config = configuration();
    write('.github/workflows/build.yml', 'jobs: {build: {runs-on: ubuntu-latest, steps: [{uses: "./"}]}}\n');
    write('.github/workflows/copilot_issue.yml', single('[self-hosted, old, Linux]'));
    const review = inspectSetupInstallation(root, config);
    expect(review.assets.find(asset => asset.path === '.github/workflows/copilot_issue.yml')?.status).toBe('customized');
    expect(review.jobs.find(job => job.file === 'copilot_issue.yml' && job.job === 'copilot-issues')?.runsOn).toEqual({ group: 'vypdev', labels: config.runners.labels });
    expect(review.jobs.find(job => job.file === 'copilot_issue.yml' && job.job === 'issue-admission')).toMatchObject({ role: 'isolated', runsOn: 'ubuntu-latest' });
    expect(compareSetupWorkflows(root, config.features, undefined, config).find(workflow => workflow.file === 'copilot_issue.yml')?.status).toBe('changed');
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config, updateExistingWorkflows: true, approvedWorkflowFiles: ['copilot_issue.yml'] });
    expect(parsed(readFileSync(join(root, '.github/workflows/copilot_issue.yml'), 'utf8')).jobs['copilot-issues']['runs-on']).toEqual({ group: 'vypdev', labels: config.runners.labels });
    expect(parsed(readFileSync(join(root, '.github/workflows/copilot_issue.yml'), 'utf8')).jobs['issue-admission']['runs-on']).toBe('ubuntu-latest');
    expect(readFileSync(join(root, '.github/workflows/build.yml'), 'utf8')).toContain('uses: "./"');
  });
  test('clean preview includes every optional asset and separates roles', () => {
    const config = configuration(); config.pullRequestApproval = { ...config.pullRequestApproval, mode: 'recommend' };
    const review = inspectSetupInstallation(root, config);
    expect(review.blockers).toEqual([]);
    expect(review.assets.filter(asset => asset.path.startsWith('.github/workflows/'))).toHaveLength(16);
    expect(review.assets).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '.github/workflows/copilot_bugbot_verification_producer.yml', enabled: true }),
    ]));
    expect(review.jobs.find(job => job.role === 'agent')?.runsOn).toEqual({ group: 'vypdev', labels: config.runners.labels });
    expect(review.jobs.find(job => job.role === 'observer')?.runsOn).toBe('ubuntu-latest');
    expect(review.jobs.find(job => job.role === 'publication')?.runsOn).toBe('ubuntu-latest');
    expect(review.changes.find(change => change.path === SETUP_RUNNER_SNAPSHOT)?.before).toBeNull();
  });
  test('disabled missing helpers remain visible', () => {
    const config = configuration(); config.features.agentProvisioning = false; config.features.credentialHealth = false;
    const review = inspectSetupInstallation(root, config);
    expect(review.assets.find(asset => asset.path.endsWith('agent-cli-provisioning.yml'))).toMatchObject({ status: 'missing', enabled: false });
    expect(review.jobs.some(job => job.file === 'copilot_credential_health.yml')).toBe(false);
  });
  test('agent provisioning follows the agent; ordinary checks have an explicit independent override', () => {
    const config = configuration(); config.runners.validation = 'agent';
    const review = inspectSetupInstallation(root, config);
    expect(review.jobs.find(job => job.file === 'agent-cli-provisioning.yml')?.runsOn).toEqual({ group: 'vypdev', labels: config.runners.labels });
    expect(review.jobs.find(job => job.file === 'copilot_credential_health.yml')).toMatchObject({ role: 'credential-health', runsOn: 'ubuntu-latest' });
    expect(review.jobs.find(job => job.role === 'isolated')?.runsOn).toBe('ubuntu-latest');
  });
  test('preview and copy use identical routing and repeat idempotently', () => {
    const config = configuration(); const before = inspectSetupInstallation(root, config);
    ensureGitHubDirs(root);
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config });
    for (const change of before.changes) expect(redactSensitiveText(readFileSync(join(root, change.path), 'utf8'))).toBe(change.after);
    expect(inspectSetupInstallation(root, config).changes).toEqual([]);
    expect(compareSetupWorkflows(root, config.features, undefined, config).every(file => file.status === 'unchanged')).toBe(true);
    const snapshot = readFileSync(join(root, SETUP_RUNNER_SNAPSHOT), 'utf8');
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config });
    expect(readFileSync(join(root, SETUP_RUNNER_SNAPSHOT), 'utf8')).toBe(snapshot);
  });
  test('compatible existing routing is backed up before explicit replacement', () => {
    write('.github/workflows/copilot_issue.yml', single('[self-hosted, old, Linux]'));
    const config = configuration(); const review = inspectSetupInstallation(root, config);
    expect(review.assets.find(asset => asset.path.endsWith('copilot_issue.yml'))?.status).toBe('customized');
    expect(review.changes.find(change => change.path.endsWith('copilot_issue.yml'))?.before).toContain('old');
    copySetupFiles(root, undefined, config.features, { setupConfiguration: config, updateExistingWorkflows: true, approvedWorkflowFiles: ['copilot_issue.yml'] });
    expect(readFileSync(join(root, '.github/workflows/copilot_issue.yml'), 'utf8')).toContain('vypdev');
    expect(existsSync(join(root, '.copilot/setup-backups'))).toBe(true);
  });
  test('source inventory preserves native workflows and generator-owned guidance', () => {
    write('.github/workflows/copilot_issue.yml', single('[self-hosted, native, Linux]').replace('run: echo fixture', 'uses: ./\n        with: {single-action: check_branch_sync_action}'));
    write('.github/workflows/native-ci.yml', workflow('  own-ci:\n    runs-on: ${{ matrix.os }}\n    steps:\n      - run: echo native\n'));
    for (const path of ['.copilot/AGENT_GUIDE.md', '.copilot/repository-profile.json', '.copilot/setup-manifest.json', '.agents/skills/copilot-repository-workflow/SKILL.md']) write(path, readFileSync(join(packageRoot, path), 'utf8'));
    const review = inspectSetupInstallation(root, configuration());
    expect(review.blockers).toEqual([]);
    expect(review.assets.find(asset => asset.path.endsWith('native-ci.yml'))?.status).toBe('source-only');
    expect(review.jobs.find(job => job.job === 'own-ci')).toMatchObject({ retained: true, runsOn: '${{ matrix.os }}' });
    const guide = readFileSync(join(root, '.copilot/AGENT_GUIDE.md'), 'utf8');
    copySetupFiles(root, undefined, configuration().features, { setupConfiguration: configuration() });
    expect(readFileSync(join(root, '.copilot/AGENT_GUIDE.md'), 'utf8')).toBe(guide);
    expect(readFileSync(join(root, '.github/workflows/native-ci.yml'), 'utf8')).toContain('echo native');
  });
  test('partial source guidance blocks before any copy', () => {
    write('.github/workflows/copilot_issue.yml', single('[self-hosted, Linux]').replace('run: echo fixture', 'uses: ./\n        with: {single-action: check_branch_sync_action}'));
    write('.copilot/AGENT_GUIDE.md', 'source guide');
    expect(inspectSetupInstallation(root, configuration()).blockers).toContain('Source guidance is incomplete. Restore it with the checked-in source generator before setup.');
    expect(() => copySetupFiles(root, undefined, configuration().features, { setupConfiguration: configuration() })).toThrow('Source guidance is incomplete');
    expect(existsSync(join(root, SETUP_RUNNER_SNAPSHOT))).toBe(false);
  });
  test('parity does not read collaborator Markdown as runtime instructions', () => {
    write('.copilot/AGENT_GUIDE.md', 'collaborator-only instructions');
    write('.agents/skills/copilot-repository-workflow/SKILL.md', 'collaborator-only skill');
    const fsApi = require('node:fs') as typeof import('node:fs');
    const original = fsApi.readFileSync;
    const spy = jest.spyOn(fsApi, 'readFileSync').mockImplementation(((...args: Parameters<typeof original>) => {
      if (String(args[0]).endsWith('AGENT_GUIDE.md') || String(args[0]).endsWith('copilot-repository-workflow/SKILL.md')) throw new Error('Collaborator Markdown must not be read.');
      return original(...args);
    }) as typeof original);
    try {
      const review = inspectSetupInstallation(root, configuration());
      expect(review.assets.find(asset => asset.path === '.copilot/AGENT_GUIDE.md')?.status).toBe('shared');
      expect(JSON.stringify(review)).not.toContain('collaborator-only');
    } finally { spy.mockRestore(); }
  });
  test.each(['{"schemaVersion":99}', '{'])('unknown generator metadata remains incompatible: %s', content => {
    write('.copilot/repository-profile.json', content);
    const review = inspectSetupInstallation(root, configuration());
    expect(review.assets.find(asset => asset.path === '.copilot/repository-profile.json')?.status).toBe('incompatible');
    expect(review.blockers.length).toBeGreaterThan(0);
    expect(() => copySetupFiles(root, undefined, configuration().features, { setupConfiguration: configuration() })).toThrow('unsupported generator');
    expect(existsSync(join(root, '.github'))).toBe(false);
  });
  test.each([['.copilot/repository-profile.json', 1], ['.copilot/setup-manifest.json', 2]] as const)('distinguishes profile and manifest generator contracts for %s', (path, contractVersion) => {
    write(path, JSON.stringify({ schemaVersion: 2, generator: { name: '@vypdev/copilot', contractVersion } }));
    const review = inspectSetupInstallation(root, configuration());
    expect(review.assets.find(asset => asset.path === path)?.status).toBe('incompatible'); expect(review.blockers).not.toEqual([]);
  });
  test('unknown routing snapshot cannot be overwritten', () => {
    write(SETUP_RUNNER_SNAPSHOT, '{"schemaVersion":99}');
    expect(inspectSetupInstallation(root, configuration()).blockers).toHaveLength(1);
    expect(() => copySetupFiles(root, undefined, configuration().features, { setupConfiguration: configuration() })).toThrow('Runner snapshot');
    expect(readFileSync(join(root, SETUP_RUNNER_SNAPSHOT), 'utf8')).toBe('{"schemaVersion":99}');
  });
  test('retain mode preserves an unknown snapshot without claiming compatibility', () => {
    write(SETUP_RUNNER_SNAPSHOT, '{"schemaVersion":99}');
    const review = inspectSetupInstallation(root, createDefaultSetupConfiguration());
    expect(review.blockers).toEqual([]); expect(review.assets.find(asset => asset.path === SETUP_RUNNER_SNAPSHOT)?.status).toBe('incompatible');
  });
  test('batch rendering returns the same profile snapshot as the preview', async () => {
    const adapter = new SetupBatchWorkspaceAdapter(); const config = configuration();
    const review = await adapter.review(config, []); const files = await adapter.render(config, []);
    for (const change of review.changes) expect(redactSensitiveText(files.find(file => file.path === change.path)!.content!)).toBe(change.after);
    expect(await adapter.render(config, files.filter(file => file.content !== null))).toEqual([]);
  });
  test('snapshot absence is a backward-compatible retain choice', () => {
    expect(renderSetupRunnerSnapshot(createDefaultSetupConfiguration())).toBeUndefined();
    expect(renderSetupRunnerSnapshot({ ...createDefaultSetupConfiguration(), runners: undefined })).toBeUndefined();
    expect(compatibleSetupRunnerSnapshot(renderSetupRunnerSnapshot(configuration())!)).toBe(true);
    expect(compatibleSetupRunnerSnapshot('null')).toBe(false);
    expect(compatibleSetupRunnerSnapshot('{')).toBe(false);
    expect(() => renderSetupRunnerSnapshot({ ...configuration(), runners: { ...configuration().runners, labels: [] } })).toThrow('Runner configuration');
  });
  test('shared snapshot stores only the chosen route and registry digest', () => {
    const selected = { id: 'shared', group: 'vypdev', labels: ['self-hosted', 'Linux'], validation: 'hosted' as const };
    const value = JSON.stringify({ schemaVersion: 1, profiles: [selected, { ...selected, id: 'private-other', group: 'unselected-infrastructure' }] });
    const content = renderSetupRunnerSnapshot({ ...configuration(), runners: { mode: 'organization-profile', profileId: selected.id,
      group: selected.group, labels: selected.labels, validation: selected.validation, source: { scope: 'organization', value } } })!;
    expect(content).not.toContain('unselected-infrastructure'); expect(content).not.toContain('private-other'); expect(content).not.toContain('"value"');
    const snapshot = JSON.parse(content);
    expect(snapshot.source).toEqual({ scope: 'organization', registryDigest: expect.stringMatching(/^[a-f0-9]{64}$/u) });
    expect(compatibleSetupRunnerSnapshot(content)).toBe(true);
    for (const source of [undefined, {}, { scope: 'unknown', registryDigest: 'a'.repeat(64) }, { scope: 'organization', registryDigest: 3 }, { scope: 'organization', registryDigest: 'invalid' }]) {
      expect(compatibleSetupRunnerSnapshot(JSON.stringify({ ...snapshot, source }))).toBe(false);
    }
    expect(compatibleSetupRunnerSnapshot(JSON.stringify({ ...snapshot, unknown: true }))).toBe(false);
    expect(compatibleSetupRunnerSnapshot(JSON.stringify({ ...snapshot, runners: { ...snapshot.runners, source: { value } } }))).toBe(false);
    expect(compatibleSetupRunnerSnapshot(JSON.stringify({ ...snapshot, runners: {} }))).toBe(false);
    expect(compatibleSetupRunnerSnapshot(JSON.stringify({ schemaVersion: 1 }))).toBe(false);
    expect(compatibleSetupRunnerSnapshot(JSON.stringify({ schemaVersion: 1, runners: configuration().runners, source: snapshot.source }))).toBe(false);
  });
  test.each(['jobs: {}\n---\njobs: {}', 'name: invalid native workflow'])('source native YAML must remain inspectable: %s', invalid => {
    write('.github/workflows/copilot_issue.yml', single('[self-hosted, Linux]').replace('run: echo fixture', 'uses: ./\n        with: {single-action: check_branch_sync_action}'));
    write('.github/workflows/native-ci.yml', invalid);
    expect(() => inspectSetupInstallation(root, configuration())).toThrow(/Workflow/u);
  });
  test.each(['file-count', 'file-bytes', 'total-bytes', 'job-count'])('review fails closed at its %s bound', bound => {
    if (bound === 'file-count') for (let i = 0; i < 101; i++) write(`.github/workflows/custom-${i}.yml`, workflow('  custom:\n    runs-on: ubuntu-latest\n'));
    if (bound === 'file-bytes') write('.github/workflows/custom.yml', 'x'.repeat(100_001));
    if (bound === 'total-bytes') for (let i = 0; i < 21; i++) write(`.github/workflows/custom-${i}.yml`, workflow('  custom:\n    runs-on: ubuntu-latest\n') + '#' + 'x'.repeat(99_000));
    if (bound === 'job-count') write('.github/workflows/custom.yml', workflow(Array.from({ length: 201 }, (_, i) => `  job${i}:\n    runs-on: ubuntu-latest\n`).join('')));
    expect(() => inspectSetupInstallation(root, configuration())).toThrow(/budget/u);
  });
});


test.each([false, true])('local discovery intent=%s is excluded from installed runner snapshots', discover => {
  const config = { ...configuration(), runners: { ...configuration().runners, discover } };
  const snapshot = renderSetupRunnerSnapshot(config)!;
  expect(snapshot).not.toContain('discover'); expect(compatibleSetupRunnerSnapshot(snapshot)).toBe(true);
  const altered = JSON.parse(snapshot); altered.runners.discover = discover;
  expect(compatibleSetupRunnerSnapshot(JSON.stringify(altered))).toBe(false);
});

test('ordinary self-hosted validation never reroutes credential-bearing health jobs', () => {
  const config = configuration(); const runners = { ...config.runners, validation: 'agent' as const };
  const template = readFileSync(join(packageRoot, 'setup/workflows/copilot_credential_health.yml'), 'utf8');
  const existing = template.replace(/runs-on: ubuntu-latest/g, 'runs-on: [self-hosted, prior, Linux]');
  const upgraded = renderSetupWorkflowUpgrade(template, existing, { file: 'copilot_credential_health.yml', runners });
  expect(load(upgraded)).toEqual(load(template));
  expect(Object.values(parsed(upgraded).jobs).length).toBeGreaterThan(1);
  expect(Object.values(parsed(upgraded).jobs).every(job => job['runs-on'] === 'ubuntu-latest')).toBe(true);
});
