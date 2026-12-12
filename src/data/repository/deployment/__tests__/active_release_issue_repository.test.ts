import { DEFAULT_DEPLOYMENT_CONFIGURATION } from '../../../../domain/deployment_configuration';
import { buildInitialDeploymentOperation } from '../../../../application/policies/deployment_plan_policy';
import { ActiveReleaseIssueRepository } from '../active_release_issue_repository';

const branch = 'release/3.5.0';
const sourceSha = 'a'.repeat(40);
const originSha = 'b'.repeat(40);
const productionSha = 'c'.repeat(40);

function description(overrides: Record<string, unknown> = {}): string {
  return `<!-- copilot-configuration-start\n${JSON.stringify({
    schemaVersion: 3, branchType: 'release', releaseBranch: branch, ...overrides,
  })}\ncopilot-configuration-end -->`;
}

function completedOperation() {
  const initial = buildInitialDeploymentOperation({
    operationId: 'operation-12345678', locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
    kind: 'release', version: '3.5.0', title: 'Release', changelog: 'Changes',
    sourceBranch: branch, sourceSha, originBranch: 'develop', originSha,
    productionBranch: 'master', developmentBranch: 'develop',
    configuration: DEFAULT_DEPLOYMENT_CONFIGURATION, publicationWorkflow: 'release_workflow.yml',
  });
  return {
    ...initial, revision: 1, phase: 'completed', publicationVerified: true, productionSha,
    publicationReceipt: { tag: 'v3.5.0', productionSha, operationId: initial.operationId,
      releaseUrl: 'https://github.com/owner/repo/releases/tag/v3.5.0' },
    reconciliationTargets: [{ targetBranch: 'develop', sourceBranch: 'master', sourceSha: productionSha, status: 'completed' }],
  };
}

function harness(records: readonly { number: number; labels?: string[]; isPullRequest?: boolean }[], bodies: Record<number, string | undefined>) {
  const issues = { listOpenIssuesByLabel: jest.fn().mockResolvedValue(records.map(record => ({
    number: record.number, labels: record.labels ?? ['release'], isPullRequest: record.isPullRequest ?? false,
  }))), getOpenIssue: jest.fn() };
  const descriptions = { getDescription: jest.fn(async (number: number) => bodies[number]) };
  return { repository: new ActiveReleaseIssueRepository(issues, descriptions), issues, descriptions };
}

describe('active release issue repository', () => {
  it('uses only current open release issues and their stored branch bindings', async () => {
    const value = harness([{ number: 70, labels: ['release', 'branched'] }, { number: 71, labels: ['other'] }, { number: 72, isPullRequest: true }],
      { 70: description(), 71: description(), 72: description() });
    await expect(value.repository.listOpenReleaseIssues('release')).resolves.toEqual([{ issueNumber: 70, branch }]);
    expect(value.issues.listOpenIssuesByLabel).toHaveBeenCalledWith('release');
    expect(value.descriptions.getDescription).toHaveBeenCalledTimes(1);
  });

  it('does not count an open issue whose durable release operation completed', async () => {
    const value = harness([{ number: 70 }], { 70: description({ deploymentOrchestration: completedOperation() }) });
    await expect(value.repository.listOpenReleaseIssues('release')).resolves.toEqual([]);
  });

  it.each([
    ['unverified publication', { ...completedOperation(), publicationVerified: false, publicationReceipt: undefined }],
    ['pending reconciliation', { ...completedOperation(), reconciliationTargets: [{
      targetBranch: 'develop', sourceBranch: 'master', sourceSha: productionSha, status: 'pending',
    }] }],
    ['missing reconciliation', { ...completedOperation(), reconciliationTargets: [] }],
  ])('keeps a completed phase with %s active', async (_state, operation) => {
    const value = harness([{ number: 70, labels: ['release', 'branched'] }],
      { 70: description({ deploymentOrchestration: operation }) });
    await expect(value.repository.listOpenReleaseIssues('release')).resolves.toEqual([{ issueNumber: 70, branch }]);
  });

  it('blocks an incomplete stored release binding without a branch-ready projection', async () => {
    const value = harness([{ number: 70 }], { 70: description() });
    await expect(value.repository.listOpenReleaseIssues('release')).rejects.toThrow('Open release issue #70');
  });

  it('recognizes the managed labels regardless of provider capitalization', async () => {
    const value = harness([{ number: 70, labels: ['RELEASE', 'BRANCHED'] }], { 70: description() });
    await expect(value.repository.listOpenReleaseIssues('release')).resolves.toEqual([{ issueNumber: 70, branch }]);
  });

  it('skips an issue before its managed branch is ready', async () => {
    const value = harness([{ number: 70 }], { 70: description({ releaseBranch: undefined }) });
    await expect(value.repository.listOpenReleaseIssues('release')).resolves.toEqual([]);
  });

  it('rejects a stored deployment operation without its release branch binding', async () => {
    const value = harness([{ number: 70 }],
      { 70: description({ releaseBranch: undefined, deploymentOrchestration: completedOperation() }) });
    await expect(value.repository.listOpenReleaseIssues('release')).rejects.toThrow('Open release issue #70');
  });

  it('blocks a branch-ready issue whose stored branch binding disappeared', async () => {
    const value = harness([{ number: 70, labels: ['release', 'BRANCHED'] }],
      { 70: description({ releaseBranch: undefined }) });
    await expect(value.repository.listOpenReleaseIssues('release')).rejects.toThrow('Open release issue #70');
  });

  it.each([
    '<!-- copilot-configuration-start\n{bad json\ncopilot-configuration-end -->',
    description({ branchType: 'hotfix' }),
    description({ deploymentOrchestration: { ...completedOperation(), sourceBranch: 'release/3.6.0' } }),
  ])('fails closed on invalid or conflicting stored release state', async (body) => {
    const value = harness([{ number: 70 }], { 70: body });
    await expect(value.repository.listOpenReleaseIssues('release')).rejects.toThrow('Open release issue #70');
  });
});
