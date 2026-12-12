import { DEFAULT_COPILOT_LIFECYCLE_LABELS } from '../../../domain/copilot_lifecycle';
import { DEFAULT_DEPLOYMENT_CONFIGURATION } from '../../../domain/deployment_configuration';
import type { DeploymentOrchestrationContext } from '../../ports/deployment_orchestration_ports';
import { Labels } from '../../../data/model/labels';
import { SingleAction } from '../../../data/model/single_action';
import { PullRequest } from '../../../data/model/pull_request';
import { ACTIONS } from '../../../data/model/action_types';
import {
  projectAgentActivityContext,
  projectBranchObservationContext,
  projectBranchSyncContext,
  projectChangeSizeContext,
  projectCommitNotificationContext,
  projectDeploymentOrchestrationContext,
  projectDeploymentPublicationContext,
  projectInactivityContext,
  projectInitialSetupContext,
  projectIssueCommentActionContext,
  projectProgressContext,
  projectRecommendStepsContext,
  projectUserRequestContext,
  type PushSingleActionContextSource,
} from '../push_single_action_contexts';

const operation = {
  stateVersion: 1,
  revision: 1,
  operationId: 'operation-12345678',
  kind: 'release',
  version: '1.2.3',
  phase: 'publishing',
  title: 'Release',
  changelog: 'Changes',
  productionSha: 'a'.repeat(40),
  reconciliationTargets: [{ targetBranch: 'develop', sourceBranch: 'release/1.2.3', sourceSha: 'b'.repeat(40), mode: 'direct', status: 'pending' }],
} as never;

type DeepMutable<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Item)[]
    ? DeepMutable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: DeepMutable<T[Key]> }
      : T;

function source(): DeepMutable<PushSingleActionContextSource> {
  return {
    owner: 'owner',
    repo: 'repo',
    issueNumber: 42,
    eventName: 'push',
    tokenUser: 'copilot-bot',
    locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
    inputs: {
      action: 'opened',
      after: '0'.repeat(40),
      setupConfiguration: { features: { release: true } },
      setupCredentials: { workflowPat: { name: 'PAT', value: 'secret' }, apiKeys: [] },
      setupRemoteConfiguration: { ownerType: 'User', repositoryVisibility: 'private' },
      setupWorkflowUpdates: ['copilot.yml', 7],
    },
    commit: {
      branch: 'feature/42-contexts',
    },
    currentConfiguration: { parentBranch: 'develop', deploymentOrchestration: operation },
    previousConfiguration: {
      recommendationState: {
        issueDescriptionFingerprint: 'description',
        recommendationFingerprint: 'recommendation',
        implementationPlan: {
          steps: [
            { title: 'Define', details: ['Contract'] },
            { title: 'Implement', details: [] },
            { title: 'Verify', details: ['Tests'] },
          ],
          acceptance: 'All relevant checks pass.',
        },
        implementationPlanLocale: 'en-US',
      },
    },
    branches: {
      development: 'develop', featureTree: 'feature', bugfixTree: 'bugfix', docsTree: 'docs',
      choreTree: 'chore', hotfixTree: 'hotfix', releaseTree: 'release',
    },
    ai: {
      getAgentConfiguration: (task) => ({ provider: 'codex', model: `${task}-model` }),
      getAiIncludeReasoning: () => true,
      getBugbotFixVerifyCommands: () => ['pnpm test'],
    },
    singleAction: {
      operationId: 'operation-12345678', version: '1.2.3', issue: 42,
      message: 'Deployment failed.', commentId: 0, commentIdInput: '', commentMode: 'create',
    },
    inactivityThresholdHours: 168,
    labels: {
      bug: 'bug', bugfix: 'bugfix', hotfix: 'hotfix',
      enhancement: 'enhancement', feature: 'feature', release: 'release', question: 'question', help: 'help',
      deploy: 'deploy', deployed: 'deployed', docs: 'docs', documentation: 'documentation', chore: 'chore',
      maintenance: 'maintenance', priorityHigh: 'priority: high', priorityMedium: 'priority: medium',
      priorityLow: 'priority: low', priorityNone: 'priority: none', sizeXxl: 'size: XXL', sizeXl: 'size: XL',
      sizeL: 'size: L', sizeM: 'size: M', sizeS: 'size: S', sizeXs: 'size: XS',
      lifecycle: DEFAULT_COPILOT_LIFECYCLE_LABELS,
      currentIssueLabels: ['feature', 'size: M'], currentPullRequestLabels: ['state:reviewing'],
      sizedLabelOnIssue: 'size: M', isRelease: false, isHotfix: false,
    },
    sizeThresholds: Object.fromEntries(
      ['xxl', 'xl', 'l', 'm', 's', 'xs'].map((key, index) => [key, { lines: 100 - index, files: 10, commits: 5 }]),
    ) as PushSingleActionContextSource['sizeThresholds'],
    project: { getProjects: () => [{
      id: 'project-1',
      title: 'Roadmap',
      type: 'organization',
      owner: 'owner',
      url: 'https://github.com/orgs/owner/projects/1',
      number: 1,
    }] },
    issue: { number: 42, reopenOnPush: true },
    pullRequest: { number: 99 },
    issueTypes: {} as never,
  };
}

describe('push and single-action context projection', () => {
  it.each(['release', 'hotfix'].flatMap(kind => [
    [kind, ACTIONS.PREPARE_DEPLOYMENT, 'isPrepareDeploymentAction'] as const,
    [kind, ACTIONS.CONTINUE_DEPLOYMENT, 'isContinueDeploymentAction'] as const,
    [kind, ACTIONS.PUBLISHED_DEPLOYMENT, 'isPublishedDeploymentAction'] as const,
    [kind, ACTIONS.FAILED_DEPLOYMENT, 'isFailedDeploymentAction'] as const,
  ]))('preserves %s model getters for %s', (kind, action, selectedFlag) => {
    const labels = new Labels(
      'bug', 'bugfix', 'hotfix', 'enhancement', 'feature', 'release', 'question', 'help',
      'deploy', 'deployed', 'docs', 'documentation', 'chore', 'maintenance',
      'priority: high', 'priority: medium', 'priority: low', 'priority: none',
      'size: XXL', 'size: XL', 'size: L', 'size: M', 'size: S', 'size: XS',
    );
    labels.currentIssueLabels = [kind, 'deploy'];
    const singleAction = new SingleAction(action, '42', '3.4.0', 'Release', 'Changes', '', '', '', 'operation-12345678');
    const pullRequest = new PullRequest(1, 1, { pull_request: { number: 99 } } as PullRequest['inputs']);
    const input = {
      ...source(), labels, singleAction, pullRequest,
      deployment: { ...DEFAULT_DEPLOYMENT_CONFIGURATION },
      workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
    } as unknown as DeploymentOrchestrationContext;

    const projected = projectDeploymentOrchestrationContext(input);
    expect(projected.singleAction).toMatchObject({
      issue: 42, version: '3.4.0', title: 'Release', changelog: 'Changes', operationId: 'operation-12345678',
    });
    for (const flag of ['isPrepareDeploymentAction', 'isContinueDeploymentAction', 'isPublishedDeploymentAction', 'isFailedDeploymentAction'] as const) {
      expect(projected.singleAction[flag]).toBe(flag === selectedFlag);
    }
    expect(projected.labels).toEqual({
      isRelease: kind === 'release', isHotfix: kind === 'hotfix',
        release: 'release',
      deploy: 'deploy', deployed: 'deployed', lifecycle: DEFAULT_COPILOT_LIFECYCLE_LABELS,
      completionProtectedLabels: labels.completionProtectedLabels,
    });
    expect(projected.pullRequest).toEqual({ number: 99 });
    expect(projected.tokenUser).toBe(input.tokenUser);
    expect(Object.isFrozen(projected.labels.completionProtectedLabels)).toBe(true);
    pullRequest.inputs = { pull_request: { number: 100 } } as PullRequest['inputs'];
    singleAction.currentSingleAction = '';
    labels.currentIssueLabels = [];
    expect(projected.singleAction[selectedFlag]).toBe(true);
    expect(projected.labels.isRelease).toBe(kind === 'release');
    expect(projected.pullRequest.number).toBe(99);
    expect(Object.isFrozen(projected.pullRequest)).toBe(true);
    expect(Object.isFrozen(projected.singleAction)).toBe(true);
  });

  it('copies and freezes deployment publication state', () => {
    const input = source();
    const projected = projectDeploymentPublicationContext(input);
    (input.currentConfiguration.deploymentOrchestration!.reconciliationTargets as unknown as unknown[]).push({});

    expect(projected).toMatchObject({ requestedOperationId: 'operation-12345678', requestedVersion: '1.2.3' });
    expect(projected.operation?.reconciliationTargets).toHaveLength(1);
    expect(Object.isFrozen(projected.operation?.reconciliationTargets)).toBe(true);
  });

  it('omits absent deployment publication state', () => {
    const input = source();
    input.currentConfiguration.deploymentOrchestration = undefined;

    expect(projectDeploymentPublicationContext(input)).toEqual({
      requestedOperationId: 'operation-12345678',
      requestedVersion: '1.2.3',
    });
  });

  it('copies optional deployment receipts and failures with an empty reconciliation list', () => {
    const input = source();
    input.currentConfiguration.deploymentOrchestration = Object.assign({}, operation, {
      reconciliationTargets: undefined,
      publicationReceipt: { releaseId: 7 },
      lastFailure: { code: 'publication-failed' },
    }) as never;

    const projected = projectDeploymentPublicationContext(input);
    expect(projected.operation?.reconciliationTargets).toEqual([]);
    expect(Object.isFrozen(projected.operation?.publicationReceipt)).toBe(true);
    expect(Object.isFrozen(projected.operation?.lastFailure)).toBe(true);
  });

  it('projects progress without repository authority and isolates copied collections', () => {
    const input = source();
    const projected = projectProgressContext(input);
    input.branches.featureTree = 'mutated';

    expect(projected.branchTypes[0]).toBe('feature');
    expect(projected.agentConfiguration.model).toBe('findings-model');
    expect(JSON.stringify(projected)).not.toContain('secret');
    expect(Object.isFrozen(projected.branchTypes)).toBe(true);
    expect(projected).not.toHaveProperty('sourceHeadSha');
  });

  it('canonicalizes a valid push head for downstream freshness checks', () => {
    const input = source();
    input.inputs!.after = 'A'.repeat(40);

    expect(projectProgressContext(input).sourceHeadSha).toBe('a'.repeat(40));
  });

  it('uses the fixed progress branch fallback for an empty development branch', () => {
    const input = source();
    input.branches.development = '';

    expect(projectProgressContext(input).developmentBranch).toBe('develop');
  });

  it('projects recommendation event and previous state as frozen facts', () => {
    const input = source();
    const projected = projectRecommendStepsContext(input);
    input.previousConfiguration!.recommendationState!.implementationPlan!.steps[0].details[0] = 'mutated';

    expect(projected).toMatchObject({ issueNumber: 42, eventAction: 'opened', tokenUser: 'copilot-bot' });
    expect(Object.isFrozen(projected.previousRecommendation)).toBe(true);
    expect(projected.previousRecommendation?.implementationPlan?.steps[0].details[0]).toBe('Contract');
    expect(Object.isFrozen(projected.previousRecommendation?.implementationPlan)).toBe(true);
    expect(Object.isFrozen(projected.previousRecommendation?.implementationPlan?.steps)).toBe(true);
    expect(Object.isFrozen(projected.previousRecommendation?.implementationPlan?.steps[0].details)).toBe(true);
    expect(projected.agentConfiguration.model).toBe('planner-model');
  });

  it('omits absent optional recommendation identity, event, and prior state', () => {
    const input = source();
    delete input.tokenUser;
    delete input.previousConfiguration;
    delete input.inputs;

    expect(projectRecommendStepsContext(input)).toEqual({
      issueNumber: 42,
      eventName: 'push',
      eventAction: '',
      agentConfiguration: { provider: 'codex', model: 'planner-model' },
      targetLocale: 'en-US',
    });
  });

  it('projects inactivity labels and fixed threshold', () => {
    expect(projectInactivityContext(source())).toEqual({
      waitingLabels: ['state:awaiting-maintainer', 'state:awaiting-issue-author'],
      activityLabel: 'state:ai-processing',
      thresholdHours: 168,
      locale: 'en-US',
      repositoryLocale: 'en-US',
      agentConfiguration: { provider: 'codex', model: 'planner-model' },
    });
  });

  it.each([
    ['0'.repeat(40), true],
    ['a'.repeat(40), false],
  ])('classifies branch deletion for after=%s', (after, deletedPush) => {
    const input = source();
    input.inputs = { ...input.inputs, after };

    const projected = projectBranchObservationContext(input);
    expect(projected).toMatchObject({
      pushedBranch: 'feature/42-contexts', deletedPush, trustedBotLogin: 'copilot-bot',
      repository: { owner: 'owner', name: 'repo' },
    });
    expect(projected.sourceHeadSha).toBe(deletedPush ? undefined : after);
  });

  it('canonicalizes the branch-observation source head and rejects malformed object ids', () => {
    const input = source();
    input.inputs!.after = 'A'.repeat(64);
    expect(projectBranchObservationContext(input).sourceHeadSha).toBe('a'.repeat(64));

    input.inputs!.after = 'not-a-git-object-id';
    expect(projectBranchObservationContext(input)).not.toHaveProperty('sourceHeadSha');
  });

  it('omits absent branch-observation actor and classifies a missing after SHA as active', () => {
    const input = source();
    delete input.tokenUser;
    delete input.inputs;

    expect(projectBranchObservationContext(input)).toEqual({
      pushedBranch: 'feature/42-contexts',
      deletedPush: false,
      repository: { owner: 'owner', name: 'repo' },
      locale: 'en-US',
      agentConfiguration: { provider: 'codex', model: 'planner-model' },
    });
  });

  it('projects a user request without exposing the repository token', () => {
    const projected = projectUserRequestContext(source());

    expect(projected).toMatchObject({ issueNumber: 42, headBranch: 'feature/42-contexts', baseBranch: 'develop' });
    expect(projected.agentConfiguration.model).toBe('fixer-model');
    expect('tokens' in projected).toBe(false);
  });

  it('preserves an explicit empty branch and uses the fallback only when both branch sources are absent', () => {
    const input = source();
    delete input.currentConfiguration.parentBranch;
    input.branches.development = '';

    expect(projectUserRequestContext(input).baseBranch).toBe('');
    expect(projectChangeSizeContext(input).baseBranch).toBe('');

    input.branches.development = undefined as never;
    expect(projectUserRequestContext(input).baseBranch).toBe('develop');
    expect(projectChangeSizeContext(input).baseBranch).toBe('develop');
  });

  it.each([
    [{ pullRequest: 99, issue: 42, fallback: 7 }, 99],
    [{ pullRequest: -1, issue: 42, fallback: 7 }, 42],
    [{ pullRequest: -1, issue: -1, fallback: 7 }, 7],
    [{ pullRequest: -1, issue: -1, fallback: -1 }, -1],
  ])('selects branch-sync conversation precedence %#', (numbers, expected) => {
    const input = source();
    input.pullRequest.number = numbers.pullRequest;
    input.issue.number = numbers.issue;
    input.issueNumber = numbers.fallback;
    const projected = projectBranchSyncContext(input);

    expect(projected.conversationNumber).toBe(expected);
    expect(Object.isFrozen(projected.verifyCommands)).toBe(true);
  });

  it('projects only the facts required to reopen an issue and isolates size facts', () => {
    const input = source();
    const notification = projectCommitNotificationContext(input);
    const size = projectChangeSizeContext(input);
    input.sizeThresholds.xxl.lines = 0;

    expect(notification).toEqual({ issueNumber: 42, reopenOnPush: true });
    expect(size.thresholds.xxl.lines).toBe(100);
    expect(size.labels).toEqual({ xxl: 'size: XXL', xl: 'size: XL', l: 'size: L', m: 'size: M', s: 'size: S', xs: 'size: XS' });
    expect(Object.isFrozen(size.projects)).toBe(true);
  });

  it('omits an absent current size', () => {
    const input = source();
    delete input.labels.sizedLabelOnIssue;

    const size = projectChangeSizeContext(input);

    expect(size).not.toHaveProperty('currentSize');
  });

  it('keeps setup input deep-frozen and omits unrelated label state', () => {
    const projected = projectInitialSetupContext(source());

    expect(projected.workflowUpdates).toEqual(['copilot.yml']);
    expect(Object.isFrozen(projected.setupCredentials)).toBe(true);
    expect('currentIssueLabels' in projected.labels).toBe(false);
    expect('isRelease' in projected.labels).toBe(false);
  });
  it('retains organization reuse authority in the immutable initial setup context', () => {
    const input = source(); input.inputs = { ...input.inputs, setupConfigurationSource: 'organization' };
    const projected = projectInitialSetupContext(input);
    expect(projected.setupConfigurationSource).toBe('organization');
    expect(Object.isFrozen(projected)).toBe(true);
    expect(projected.setupCredentials).toEqual(input.inputs.setupCredentials);
  });

  it('rejects non-object setup payloads and non-array workflow updates', () => {
    const input = source();
    input.inputs = {
      setupConfiguration: [],
      setupCredentials: null,
      setupRemoteConfiguration: 'invalid',
      setupWorkflowUpdates: 'invalid',
    };

    expect(projectInitialSetupContext(input)).toMatchObject({ workflowUpdates: [] });
    expect(projectInitialSetupContext(input)).not.toHaveProperty('setupConfiguration');
    expect(projectInitialSetupContext(input)).not.toHaveProperty('setupCredentials');
    expect(projectInitialSetupContext(input)).not.toHaveProperty('setupRemoteConfiguration');
  });

  it('projects a valid issue-comment command', () => {
    expect(projectIssueCommentActionContext(source())).toEqual({
      kind: 'ready', issueNumber: 42, request: { mode: 'create', message: 'Deployment failed.' },
    });
  });

  it('projects invalid issue-comment input as an explicit failure fact', () => {
    const input = source();
    input.singleAction.message = ' ';

    expect(projectIssueCommentActionContext(input)).toMatchObject({ kind: 'invalid' });
  });

  it.each([
    ['issues', 42, 'issue'],
    ['pull_request', 99, 'pull-request'],
    ['pull_request_review_comment', 99, 'pull-request'],
  ] as const)('projects %s activity target', (eventName, number, kind) => {
    const input = source();
    input.eventName = eventName;

    expect(projectAgentActivityContext(input).target).toMatchObject({ number, kind });
  });

  it('omits an invalid activity target', () => {
    const input = source();
    input.issue.number = -1;
    input.issueNumber = -1;

    expect(projectAgentActivityContext(input).target).toBeUndefined();
  });

  it('defaults missing activity label collections to an empty frozen list', () => {
    const input = source();
    input.eventName = 'pull_request';
    input.labels.currentPullRequestLabels = undefined as never;

    const projected = projectAgentActivityContext(input);
    expect(projected.target?.labels).toEqual([]);
    expect(Object.isFrozen(projected.target?.labels)).toBe(true);
  });

  it('removes deployment credentials and isolates mutable state from the route aggregate', () => {
    const raw = {
      owner: 'owner', repo: 'repo', tokens: { token: 'secret-token' },
      branches: { defaultBranch: 'master', development: 'develop', releaseTree: 'release', hotfixTree: 'hotfix' },
      workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
      locale: { repository: 'fr-FR', issue: 'es-ES', pullRequest: 'de-DE', issueOverride: 'es-ES', pullRequestOverride: 'de-DE' },
      ai: { getAgentConfiguration: () => ({ provider: 'codex', model: 'planner-model' }) },
      labels: { isRelease: true, isHotfix: false, deploy: 'deploy', deployed: 'deployed', lifecycle: DEFAULT_COPILOT_LIFECYCLE_LABELS },
      deployment: { ...DEFAULT_DEPLOYMENT_CONFIGURATION },
      singleAction: {
        issue: 42, version: '1.2.3', title: 'Release', changelog: 'Changes', operationId: 'operation-12345678',
        message: '', isPrepareDeploymentAction: true, isContinueDeploymentAction: false,
        isPublishedDeploymentAction: false, isFailedDeploymentAction: false,
      },
      pullRequest: { number: -1 },
      currentConfiguration: { branchType: 'release', releaseBranch: 'release/1.2.3', deploymentOrchestration: operation },
    } as unknown as DeploymentOrchestrationContext;
    const projected = projectDeploymentOrchestrationContext(raw);
    projected.currentConfiguration.releaseBranch = 'release/changed';
    const explicitConfiguration = projectDeploymentOrchestrationContext({
      ...raw,
      agentConfiguration: { provider: 'codex', model: 'explicit-planner' },
    });
    const withoutConfiguration = projectDeploymentOrchestrationContext({ ...raw, ai: undefined });
    const withLocaleSnapshot = projectDeploymentOrchestrationContext({
      ...raw,
      currentConfiguration: {
        ...raw.currentConfiguration,
        deploymentOrchestration: {
          ...(operation as unknown as Record<string, unknown>),
          locale: { repository: 'en-US', issue: 'es-ES', pullRequest: 'de-DE' },
        } as never,
      },
    });
    const withoutOperation = projectDeploymentOrchestrationContext({
      ...raw,
      currentConfiguration: { ...raw.currentConfiguration, deploymentOrchestration: undefined },
    });

    expect('tokens' in projected).toBe(false);
    expect(raw.currentConfiguration.releaseBranch).toBe('release/1.2.3');
    expect(Object.isFrozen(projected.branches)).toBe(true);
    expect(projected.locale).toEqual(raw.locale);
    expect(Object.isFrozen(projected.locale)).toBe(true);
    expect(projected.agentConfiguration).toEqual({ provider: 'codex', model: 'planner-model' });
    expect(Object.isFrozen(projected.agentConfiguration)).toBe(true);
    expect(explicitConfiguration.agentConfiguration).toEqual({ provider: 'codex', model: 'explicit-planner' });
    expect(withoutConfiguration).not.toHaveProperty('agentConfiguration');
    expect(withLocaleSnapshot.currentConfiguration.deploymentOrchestration?.locale)
      .toEqual({ repository: 'en-US', issue: 'es-ES', pullRequest: 'de-DE' });
    expect(Object.isFrozen(withLocaleSnapshot.currentConfiguration.deploymentOrchestration?.locale)).toBe(true);
    expect(withoutOperation.currentConfiguration.deploymentOrchestration).toBeUndefined();
  });
});

test.each(['create', 'preserve', 'invalid', undefined])('VSO-09 projects only the reviewed action state %s', state => {
  const value = source(); value.inputs!.setupVerificationActionState = state;
  expect(projectInitialSetupContext(value).verificationActionState).toBe(state === 'create' || state === 'preserve' ? state : undefined);
});
