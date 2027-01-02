import type { Execution } from "../../../data/model/execution";
import { Ai } from "../../../data/model/ai";
import { Result } from "../../../data/model/result";
import { IssueUseCase } from "../issue_use_case";

jest.mock("../../../utils/logger", () => ({ logInfo: jest.fn(), logError: jest.fn() }));

const mockCheckPermissionsInvoke = jest.fn();
const mockCloseNotAllowedInvoke = jest.fn();
const mockRemoveIssueBranchesInvoke = jest.fn();
const mockAssignMemberInvoke = jest.fn();
const mockUpdateTitleInvoke = jest.fn();
const mockUpdateIssueTypeInvoke = jest.fn();
const mockLinkIssueProjectInvoke = jest.fn();
const mockCheckPriorityInvoke = jest.fn();
const mockResumeProjectInvoke = jest.fn();
const mockPrepareBranchesInvoke = jest.fn();
const mockReconcileBranchReadinessInvoke = jest.fn();
const mockRemoveNotNeededInvoke = jest.fn();
const mockDeployAddedInvoke = jest.fn();
const mockRecommendStepsInvoke = jest.fn();
const mockAnswerIssueHelpInvoke = jest.fn();
const mockListIssueComments = jest.fn();

const implementationPlan = {
  steps: [
    { title: 'Define the change', details: [] },
    { title: 'Implement the change', details: [] },
    { title: 'Verify the change', details: [] },
  ],
  acceptance: 'The requested behavior is verified.',
};

const workflowSteps = {
  checkPermissions: { taskId: 'check-permissions', invoke: mockCheckPermissionsInvoke },
  closeNotAllowedIssue: { taskId: 'close-not-allowed', invoke: mockCloseNotAllowedInvoke },
  removeIssueBranches: { taskId: 'remove-branches', invoke: mockRemoveIssueBranchesInvoke },
  assignMemberToIssue: { taskId: 'assign-member', invoke: mockAssignMemberInvoke },
  updateTitle: { taskId: 'update-title', invoke: mockUpdateTitleInvoke },
  updateIssueType: { taskId: 'update-type', invoke: mockUpdateIssueTypeInvoke },
  linkIssueProject: { taskId: 'link-project', invoke: mockLinkIssueProjectInvoke },
  checkPriorityIssueSize: { taskId: 'check-priority', invoke: mockCheckPriorityInvoke },
  resumeIssueProject: { taskId: 'resume-project', invoke: mockResumeProjectInvoke },
  prepareBranches: { taskId: 'prepare-branches', invoke: mockPrepareBranchesInvoke },
  removeNotNeededBranches: { taskId: 'remove-not-needed', invoke: mockRemoveNotNeededInvoke },
  deployAdded: { taskId: 'DeployAddedUseCase', invoke: mockDeployAddedInvoke },
};

function minimalExecution(overrides: Record<string, unknown> = {}): Execution {
  const defaultIssue = { number: 8, opened: false, creator: 'alice', title: 'Issue', body: '', labeled: false, labelAdded: '', desiredAssigneesCount: 1, issueManagedBranches: true };
  const defaultPullRequest = { number: -1, opened: false, creator: '', title: '', id: '', desiredAssigneesCount: 0 };
  const defaultLabels = {
    isRelease: false,
    isQuestion: false,
    isHelp: false,
    isMandatoryBranchedLabel: false,
    currentIssueLabels: [],
    isHotfix: false,
    isBugfix: false,
    isBug: false,
    isFeature: false,
    isEnhancement: false,
    isDocs: false,
    isDocumentation: false,
    isChore: false,
    isMaintenance: false,
    containsBranchedLabel: false,
    priorityLabelOnIssue: undefined,
    priorityLabelOnIssueProcessable: false,
    priorityHigh: 'priority: high',
    priorityMedium: 'priority: medium',
    priorityLow: 'priority: low',
    feature: 'feature',
    bugfix: 'bugfix',
    deploy: 'deploy',
  };
  const base = {
    cleanIssueBranches: false,
    issueStartDecision: { started: true, branchRequired: true, sddRequired: false, helpRequired: false },
    isIssue: true,
    isPullRequest: false,
    issueNumber: 8,
    tokens: { token: 'secret' },
    owner: 'org',
    repo: 'repo',
    issue: defaultIssue,
    pullRequest: defaultPullRequest,
    labels: defaultLabels,
    emoji: { emojiLabeledTitle: false, branchManagementEmoji: '' },
    release: { active: false },
    hotfix: { active: false },
    project: {
      getProjects: () => [],
      getProjectColumnIssueCreated: () => 'Todo',
      getProjectColumnPullRequestCreated: () => 'Review',
      getProjectColumnIssueInProgress: () => 'In Progress',
    },
    branches: {
      main: 'main', defaultBranch: 'main', development: 'develop',
      featureTree: 'feature', bugfixTree: 'bugfix', docsTree: 'docs', choreTree: 'chore', hotfixTree: 'hotfix',
    },
    issueTypes: Object.fromEntries([
      'task', 'bug', 'feature', 'documentation', 'maintenance', 'hotfix', 'release', 'question', 'help',
    ].flatMap((name) => [[name, name], [`${name}Description`, `${name} description`], [`${name}Color`, 'BLUE']])),
    managementBranch: 'feature',
    previousConfiguration: undefined,
    currentConfiguration: {},
    commitPrefixBuilder: '',
    workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
    eventName: '',
    locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
    ai: new Ai("", "model", false, [], false, "low", 20),
    ...overrides,
  } as Record<string, unknown>;
  if (overrides.issue) base.issue = { ...defaultIssue, ...(overrides.issue as object) };
  if (overrides.pullRequest) base.pullRequest = { ...defaultPullRequest, ...(overrides.pullRequest as object) };
  if (overrides.labels) base.labels = { ...defaultLabels, ...(overrides.labels as object) };
  return base as unknown as Execution;
}

function createUseCase(
  actorAuthorizationPort?: ConstructorParameters<typeof IssueUseCase>[4],
  preBranchSddGate?: ConstructorParameters<typeof IssueUseCase>[5],
  reconcileBranchReadiness: jest.Mock = mockReconcileBranchReadinessInvoke,
): IssueUseCase {
  return new IssueUseCase(
    { taskId: "RecommendStepsUseCase", invoke: mockRecommendStepsInvoke },
    { taskId: "AnswerIssueHelpUseCase", invoke: mockAnswerIssueHelpInvoke },
    reconcileBranchReadiness ? {
      ...workflowSteps,
      reconcileBranchReadiness: { taskId: 'ReconcileBranchReadinessUseCase', invoke: reconcileBranchReadiness },
    } : workflowSteps,
    { listIssueComments: mockListIssueComments },
    actorAuthorizationPort,
    preBranchSddGate,
  );
}

describe("IssueUseCase", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckPermissionsInvoke.mockResolvedValue([
      new Result({ id: "perm", success: true, executed: false, steps: [] }),
    ]);
    mockCloseNotAllowedInvoke.mockResolvedValue([]);
    mockRemoveIssueBranchesInvoke.mockResolvedValue([]);
    mockAssignMemberInvoke.mockResolvedValue([]);
    mockUpdateTitleInvoke.mockResolvedValue([]);
    mockUpdateIssueTypeInvoke.mockResolvedValue([]);
    mockLinkIssueProjectInvoke.mockResolvedValue([]);
    mockCheckPriorityInvoke.mockResolvedValue([]);
    mockResumeProjectInvoke.mockResolvedValue([new Result({ id: "resume-project", success: true, executed: false })]);
    mockPrepareBranchesInvoke.mockResolvedValue({ results: [], configurationPatch: {} });
    mockReconcileBranchReadinessInvoke.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: true, executed: false,
      payload: { branchName: 'feature/8-issue', branchSha: 'a'.repeat(40) },
    })]);
    mockRemoveNotNeededInvoke.mockResolvedValue([]);
    mockDeployAddedInvoke.mockResolvedValue([]);
    mockRecommendStepsInvoke.mockResolvedValue({ results: [] });
    mockAnswerIssueHelpInvoke.mockResolvedValue([]);
    mockListIssueComments.mockResolvedValue([]);
  });

  it.each(['labeled', 'unlabeled'])('preserves completed branch and SDD artifacts on a closed issue %s callback', async action => {
    const readiness = jest.fn().mockResolvedValue([]);
    const param = minimalExecution({ eventName: 'issues', inputs: { action, issue: { number: 8, state: 'closed' } },
      issueStartDecision: { started: action === 'labeled', branchRequired: action === 'labeled', sddRequired: false, helpRequired: false } });
    const result = await createUseCase(undefined, undefined, readiness).invoke(param);
    expect(result).toMatchObject([{ success: true, executed: false }]);
    expect(readiness).not.toHaveBeenCalled(); expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(mockRemoveIssueBranchesInvoke).not.toHaveBeenCalled(); expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
  });

  it.each([false, true])('resumes reopened Project before enrichment with sddRequired=%s', async sddRequired => {
    const gate = { begin: jest.fn().mockResolvedValue({ status: 'published', branchName: 'feature/8-existing', results: [] }), publish: jest.fn() };
    await createUseCase(undefined, gate as never).invoke(minimalExecution({ eventName: 'issues', inputs: { action: 'reopened', issue: { state: 'open' } },
      issueStartDecision: { started: true, branchRequired: true, sddRequired, helpRequired: false } }));
    expect(mockResumeProjectInvoke).toHaveBeenCalledWith({ issueNumber: 8, columnName: 'In Progress', projects: [] });
    expect(mockLinkIssueProjectInvoke.mock.invocationCallOrder[0]).toBeLessThan(mockResumeProjectInvoke.mock.invocationCallOrder[0]);
    expect(mockResumeProjectInvoke.mock.invocationCallOrder[0]).toBeLessThan(mockCheckPriorityInvoke.mock.invocationCallOrder[0]);
  });

  it('stops enrichment after failed reopened Project reconciliation', async () => {
    mockResumeProjectInvoke.mockResolvedValue([new Result({ id: 'resume-project', success: false, executed: true })]);
    const results = await createUseCase().invoke(minimalExecution({ eventName: 'issues', inputs: { action: 'reopened' } }));
    expect(results.some(result => !result.success)).toBe(true);
    expect(mockCheckPriorityInvoke).not.toHaveBeenCalled(); expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it.each([
    ['unstarted', { issueStartDecision: { started: false, branchRequired: true, sddRequired: false } }],
    ['branchless', { issueStartDecision: { started: true, branchRequired: false, sddRequired: false } }],
    ['closed', { inputs: { action: 'reopened', issue: { state: 'closed' } } }],
    ['unmanaged', { issueWorkflowAdmission: { status: 'unmanaged' } }],
    ['unauthorized', {}],
  ])('does not resume a %s issue', async (kind, overrides) => {
    if (kind === 'unauthorized') mockCheckPermissionsInvoke.mockResolvedValue([new Result({ id: 'perm', success: false, executed: true })]);
    await createUseCase().invoke(minimalExecution({ eventName: 'issues', inputs: { action: 'reopened' }, ...overrides }));
    expect(mockResumeProjectInvoke).not.toHaveBeenCalled();
  });

  it.each(['missing capability', 'empty result'])('stops resumed enrichment with %s', async kind => {
    const steps = { ...workflowSteps, ...(kind === 'missing capability' ? { resumeIssueProject: undefined } : {}) };
    if (kind === 'empty result') mockResumeProjectInvoke.mockResolvedValue([]);
    const useCase = new IssueUseCase({ taskId: 'recommend', invoke: mockRecommendStepsInvoke },
      { taskId: 'answer', invoke: mockAnswerIssueHelpInvoke }, steps, { listIssueComments: mockListIssueComments });
    const results = await useCase.invoke(minimalExecution({ eventName: 'issues', inputs: { action: 'reopened' } }));
    expect(results.some(result => !result.success)).toBe(true);
    expect(mockCheckPriorityInvoke).not.toHaveBeenCalled(); expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it("closes and returns early when permissions fail", async () => {
    mockCheckPermissionsInvoke.mockResolvedValue([
      new Result({ id: "perm", success: false, executed: true, steps: [] }),
    ]);
    mockCloseNotAllowedInvoke.mockResolvedValue([
      new Result({ id: "close", success: true, executed: true, steps: [] }),
    ]);
    const param = minimalExecution();

    const results = await createUseCase().invoke(param);

    expect(mockCloseNotAllowedInvoke).toHaveBeenCalledWith({ issueNumber: 8 });
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(results).toHaveLength(2);
  });

  it("fails closed when the permission step returns no result", async () => {
    mockCheckPermissionsInvoke.mockResolvedValue([]);
    const param = minimalExecution();

    const results = await createUseCase().invoke(param);

    expect(results[0].success).toBe(false);
    expect(results[0].errors[0]).toEqual(
      new Error("Permission check returned no result."),
    );
    expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it("removes issue branches when cleanup is requested", async () => {
    mockRemoveIssueBranchesInvoke.mockResolvedValue([
      new Result({ id: "remove", success: true, executed: true, steps: [] }),
    ]);
    const param = minimalExecution({ cleanIssueBranches: true });

    await createUseCase().invoke(param);

    expect(mockRemoveIssueBranchesInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }));
  });

  it('prepares a managed branch when in-progress starts work without a branched label', async () => {
    const param = minimalExecution({
      issue: { issueManagedBranches: true, labeled: true, labelAdded: 'in-progress' },
      labels: { currentIssueLabels: ['feature', 'in-progress'], containsBranchedLabel: false },
    });

    await createUseCase().invoke(param);

    expect(mockPrepareBranchesInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8, issueTitle: 'Issue' }));
    expect(param.labels.currentIssueLabels).not.toContain('branched');
  });

  it('keeps a blocked SDD outcome primary instead of adding the welcome fallback (#714)', async () => {
    const begin = jest.fn().mockResolvedValue({ status: 'blocked', results: [new Result({
      id: 'PreBranchSddGateUseCase', success: false, executed: true,
    })] });
    const publish = jest.fn();
    const param = minimalExecution({ tokenUser: 'vypbot', eventName: 'issues',
      inputs: { eventName: 'issues', action: 'opened' }, issue: { opened: true },
      issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    const results = await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(results.some(result => result.id === 'CopilotWelcomeUseCase')).toBe(false);
    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps the material title while a pre-branch SDD feature is paused', async () => {
    const begin = jest.fn();
    const param = minimalExecution({ preBranchSdd: true, issueWorkflowKind: 'feature',
      issueStartDecision: { started: false, branchRequired: false, sddRequired: false, helpRequired: false } });
    await createUseCase(undefined, { begin } as never).invoke(param);
    expect(mockUpdateTitleInvoke).toHaveBeenCalledWith(expect.objectContaining({ preserveIssueTitle: true }));
    expect(begin).not.toHaveBeenCalled();
  });

  it('waits for SDD answers without preparing a branch or deployment', async () => {
    const begin = jest.fn().mockResolvedValue({ status: 'waiting', results: [new Result({ id: 'PreBranchSddGateUseCase', success: true, executed: true })] });
    const publish = jest.fn();
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8, baseBranch: 'develop' }));
    expect(mockUpdateTitleInvoke).toHaveBeenCalledWith(expect.objectContaining({ preserveIssueTitle: true }));
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('fails closed when the configured SDD gate is unavailable', async () => {
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    const results = await createUseCase().invoke(param);
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'PreBranchSddGateUseCase', success: false,
    })]));
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
  });

  it('prepares the linked branch only after SDD validation and then publishes the draft', async () => {
    const gate = {
      status: 'drafted', results: [new Result({ id: 'PreBranchSddGateUseCase', success: true, executed: true })],
      prepared: { plan: { path: 'specs/payments.md' } }, record: { issueNumber: 8 },
    };
    const begin = jest.fn().mockResolvedValue(gate);
    const publish = jest.fn().mockResolvedValue({ status: 'published', branchName: 'feature/8-issue', commitSha: 'a'.repeat(40), results: [] });
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: true, executed: true })],
      configurationPatch: { workingBranch: 'feature/8-issue' },
    });
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(mockPrepareBranchesInvoke).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }), gate, 'feature/8-issue');
  });

  it('pauses branch-dependent work when SDD publication fails after branch preparation', async () => {
    const gate = {
      status: 'drafted', results: [], prepared: { plan: { path: 'specs/payments.md' } }, record: { issueNumber: 8 },
    };
    const begin = jest.fn().mockResolvedValue(gate);
    const publish = jest.fn().mockResolvedValue({ status: 'blocked', results: [new Result({ id: 'PreBranchSddGateUseCase', success: false, executed: true })] });
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: true, executed: true })],
      configurationPatch: { workingBranch: 'feature/8-issue' },
    });
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
  });

  it('does not publish a validated SDD when branch preparation fails', async () => {
    const gate = { status: 'drafted', results: [], prepared: { plan: { path: 'specs/payments.md' } }, record: { issueNumber: 8 } };
    const begin = jest.fn().mockResolvedValue(gate);
    const publish = jest.fn();
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true })],
      configurationPatch: { workingBranch: 'feature/8-issue' },
    });
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    const results = await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(publish).not.toHaveBeenCalled();
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'PreBranchSddGateUseCase', success: false })]));
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
  });

  it('1268 review: a blocked deploy after SDD branch preparation failure names branch recovery', async () => {
    const gate = { status: 'drafted', results: [], prepared: { plan: { path: 'specs/payments.md' } }, record: { issueNumber: 8 } };
    const begin = jest.fn().mockResolvedValue(gate);
    const publish = jest.fn();
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true })],
      configurationPatch: {},
    });
    const results = await createUseCase(undefined, { begin, publish } as never).invoke(minimalExecution({
      issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false },
      issue: { labeled: true, labelAdded: 'deploy' }, labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
    }));

    expect(publish).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      steps: [expect.stringContaining('branch preparation')],
      errors: [expect.objectContaining({ recovery: expect.objectContaining({ id: 'deploy-dispatch-branch-preparation-blocked' }) })],
    })]));
  });

  it('1268 review: an SDD gate waiting before drafting has its own deploy recovery', async () => {
    const begin = jest.fn().mockResolvedValue({ status: 'waiting', results: [new Result({
      id: 'PreBranchSddGateUseCase', success: false, executed: true,
    })] });
    const results = await createUseCase(undefined, { begin, publish: jest.fn() } as never).invoke(minimalExecution({
      issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false },
      issue: { labeled: true, labelAdded: 'deploy' }, labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
    }));
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      errors: [expect.objectContaining({ recovery: expect.objectContaining({ id: 'deploy-dispatch-sdd-gate-unready' }) })],
    })]));
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
  });

  it('1268 review: an eligible deploy before the in-progress label names the start prerequisite', async () => {
    const results = await createUseCase().invoke(minimalExecution({
      issueStartDecision: { started: false, branchRequired: true, sddRequired: false, helpRequired: false },
      issue: { labeled: true, labelAdded: 'deploy' }, labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
      issueWorkflowAdmission: { status: 'eligible', kind: 'release' },
    }));
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      errors: [expect.objectContaining({ recovery: expect.objectContaining({ id: 'deploy-dispatch-issue-not-started' }) })],
    })]));
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
  });

  it.each([false, true])('1268 review: unmanaged eligible deploy is visible before route (SDD=%s)', async preBranchSdd => {
    const results = await createUseCase().invoke(minimalExecution({
      preBranchSdd,
      issue: { issueManagedBranches: false, labeled: true, labelAdded: 'deploy' }, labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
      issueWorkflowAdmission: { status: 'eligible', kind: 'release' },
    }));
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      errors: [expect.objectContaining({ recovery: expect.objectContaining({ id: 'deploy-dispatch-branch-unmanaged' }) })],
    })]));
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it('publishes a recovered SDD draft on its existing branch without preparing another', async () => {
    const gate = {
      status: 'drafted', results: [], prepared: { plan: { path: 'specs/payments.md' } },
      record: { issueNumber: 8, branchName: 'feature/8-issue' },
    };
    const begin = jest.fn().mockResolvedValue(gate);
    const publish = jest.fn().mockResolvedValue({ status: 'published', branchName: 'feature/8-issue', results: [] });
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith(expect.anything(), gate, 'feature/8-issue');
    expect(param.currentConfiguration.workingBranch).toBe('feature/8-issue');
  });

  it('resumes a published SDD without creating or republishing the branch', async () => {
    const begin = jest.fn().mockResolvedValue({ status: 'published', branchName: 'feature/8-issue', results: [] });
    const publish = jest.fn();
    const param = minimalExecution({ issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false } });
    await createUseCase(undefined, { begin, publish } as never).invoke(param);
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(param.currentConfiguration.workingBranch).toBe('feature/8-issue');
  });

  it('applies only the explicit successful branch configuration patch at the route boundary', async () => {
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'branch', success: true, executed: true })],
      configurationPatch: {
        parentBranch: 'develop',
        workingBranch: 'feature/8-issue',
        releaseBranch: 'release/2.0.0',
        releaseOriginBranch: 'develop',
        releaseOriginSha: 'abc',
        hotfixBranch: 'hotfix/2.0.1',
        hotfixOriginSha: 'def',
      },
    });
    const param = minimalExecution({ currentConfiguration: { branchType: 'feature' } });

    const results = await createUseCase().invoke(param);

    expect(param.currentConfiguration).toMatchObject({
      branchType: 'feature',
      parentBranch: 'develop',
      workingBranch: 'feature/8-issue',
      releaseBranch: 'release/2.0.0',
      releaseOriginBranch: 'develop',
      releaseOriginSha: 'abc',
      hotfixBranch: 'hotfix/2.0.1',
      hotfixOriginSha: 'def',
    });
    expect(results.some((result) => result.id === 'branch')).toBe(true);
  });

  it('ignores a manually applied branched label when branch management is disabled', async () => {
    const param = minimalExecution({
      cleanIssueBranches: true,
      issueStartDecision: { started: true, branchRequired: false, sddRequired: false, helpRequired: false },
      issue: { issueManagedBranches: false },
      labels: { currentIssueLabels: ['feature', 'in-progress', 'branched'], containsBranchedLabel: true },
    });

    await createUseCase().invoke(param);

    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(mockRemoveIssueBranchesInvoke).not.toHaveBeenCalled();
    expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
  });

  it('defers branch cleanup and deployment until the exact linked branch is verified', async () => {
    const reconcile = jest.fn().mockResolvedValue([
      new Result({ id: 'ReconcileBranchReadinessUseCase', success: true, executed: false }),
    ]);
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: true, executed: true })],
      configurationPatch: { workingBranch: 'feature/8-issue' },
    });
    const param = minimalExecution({
      issue: { issueManagedBranches: true, labeled: true, labelAdded: 'deploy' },
      labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
    });
    await createUseCase(undefined, undefined, reconcile).invoke(param);
    expect(reconcile).toHaveBeenCalledWith({
      issueNumber: 8, branchName: 'feature/8-issue', sddRequired: false, sddPublished: false,
    });
    expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();

    reconcile.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: true, executed: false,
      payload: { branchName: 'feature/8-issue', branchSha: 'a'.repeat(40) },
    })]);
    await createUseCase(undefined, undefined, reconcile).invoke(param);
    expect(mockRemoveNotNeededInvoke).toHaveBeenCalledTimes(1);
    expect(mockDeployAddedInvoke).toHaveBeenCalledTimes(1);
  });

  it('1268: reports a blocked deploy event when the release branch is not issue linked', async () => {
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: true, executed: false })],
      configurationPatch: { workingBranch: 'release/3.19.0' },
    });
    mockReconcileBranchReadinessInvoke.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: true, executed: false,
      steps: ['Branch readiness is pending verification.'],
    })]);
    const results = await createUseCase().invoke(minimalExecution({
      issue: { labeled: true, labelAdded: 'deploy' },
      labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
    }));

    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      steps: [expect.stringContaining('not dispatched')],
      errors: [expect.objectContaining({
        message: expect.stringContaining('linked branch'),
        recovery: expect.objectContaining({ id: 'deploy-dispatch-link-unverified' }),
      })],
    })]));
  });

  it('1368: reports failed branch preparation as the deploy block without inventing a linked branch', async () => {
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true })],
      configurationPatch: {},
    });
    mockReconcileBranchReadinessInvoke.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: false, executed: true,
    })]);
    const execution = minimalExecution({
      issue: { labeled: true, labelAdded: 'deploy' },
      labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
    });

    const results = await createUseCase().invoke(execution);

    expect(mockReconcileBranchReadinessInvoke).toHaveBeenCalledWith({
      issueNumber: 8, branchName: undefined, sddRequired: false, sddPublished: false,
    });
    expect(execution.currentConfiguration.workingBranch).toBeUndefined();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      errors: [expect.objectContaining({
        recovery: expect.objectContaining({ id: 'deploy-dispatch-branch-preparation-blocked' }),
      })],
    })]));
  });

  it('retains the preparation failure even when branch reconciliation independently reports ready', async () => {
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true })],
      configurationPatch: { workingBranch: 'release/3.20.1' },
    });
    mockReconcileBranchReadinessInvoke.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: true, executed: false,
      payload: { branchName: 'release/3.20.1', branchSha: 'a'.repeat(40) },
    })]);
    const results = await createUseCase().invoke(minimalExecution({
      issue: { labeled: true, labelAdded: 'deploy' },
      labels: { isRelease: true },
      release: { active: true, version: '3.20.1', branch: 'release/3.20.1' },
    }));

    expect(mockReconcileBranchReadinessInvoke).toHaveBeenCalledTimes(1);
    expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled();
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      errors: [expect.objectContaining({
        recovery: expect.objectContaining({ id: 'deploy-dispatch-branch-preparation-blocked' }),
      })],
    })]));
  });

  it('withholds implementation guidance when a failed preparation is followed by ready reconciliation', async () => {
    mockPrepareBranchesInvoke.mockResolvedValue({
      results: [new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true })],
      configurationPatch: { workingBranch: 'feature/8-issue' },
    });
    mockReconcileBranchReadinessInvoke.mockResolvedValue([new Result({
      id: 'ReconcileBranchReadinessUseCase', success: true, executed: false,
      payload: { branchName: 'feature/8-issue', branchSha: 'a'.repeat(40) },
    })]);

    await createUseCase().invoke(minimalExecution({ issue: { labeled: true, labelAdded: 'in-progress' } }));

    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid', { status: 'invalid', kind: 'release', missingHeadings: ['Version'] }],
    ['disabled', { status: 'disabled', kind: 'release' }],
    ['conflict', { status: 'conflict', kinds: ['release', 'hotfix'] }],
  ] as const)('1268 review: reports an unready %s deploy admission without dispatch', async (_kind, admission) => {
    const results = await createUseCase().invoke(minimalExecution({
      eventName: 'issues', inputs: { action: 'labeled' },
      issue: { labeled: true, labelAdded: 'deploy' }, labels: { isRelease: true },
      release: { active: true, version: '3.19.0', branch: 'release/3.19.0' },
      issueWorkflowAdmission: admission,
    }));
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      steps: [expect.stringContaining('not dispatched')],
    })]));
    expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it.each(['preparation failed', 'verification failed', 'verification pending', 'empty verification'])(
    'withholds implementation guidance when branch %s', async kind => {
      const failure = new Result({ id: 'PrepareBranchesUseCase', success: false, executed: true,
        steps: ['Unable to prepare the issue branch.'] });
      if (kind === 'preparation failed') mockPrepareBranchesInvoke.mockResolvedValue({ results: [failure], configurationPatch: {} });
      const readiness = kind === 'verification failed'
        ? [new Result({ id: 'ReconcileBranchReadinessUseCase', success: false, executed: true })]
        : kind === 'empty verification' ? []
          : [new Result({ id: 'ReconcileBranchReadinessUseCase', success: true, executed: false })];
      mockReconcileBranchReadinessInvoke.mockResolvedValue(readiness);
      const param = minimalExecution({ issue: { labeled: true, labelAdded: 'in-progress' } });

      const results = await createUseCase().invoke(param);

      expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
      expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled();
      expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
      expect(param.currentConfiguration.recommendationState).toBeUndefined();
      if (kind === 'preparation failed') expect(results).toContain(failure);
    },
  );

  it('keeps branchless implementation guidance available without branch evidence', async () => {
    mockReconcileBranchReadinessInvoke.mockResolvedValue([]);
    await createUseCase().invoke(minimalExecution({
      issueStartDecision: { started: true, branchRequired: false, sddRequired: false, helpRequired: false },
      issue: { labeled: true, labelAdded: 'in-progress', issueManagedBranches: false },
    }));
    expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
    expect(mockRecommendStepsInvoke).toHaveBeenCalledTimes(1);
  });

  it("recommends steps for a newly opened non-release issue", async () => {
    mockRecommendStepsInvoke.mockResolvedValue({
      results: [new Result({
        id: "RecommendStepsUseCase",
        success: true,
        executed: true,
        payload: { issueNumber: 8, implementationPlan },
      })],
    });
    const param = minimalExecution({
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
      labels: { isRelease: false, isQuestion: false, isHelp: false },
    });

    const results = await createUseCase().invoke(param);

    expect(mockRecommendStepsInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }));
    expect(results.some((result) => result.id === "RecommendStepsUseCase")).toBe(true);
    expect(results.some((result) => result.id === "CopilotWelcomeUseCase")).toBe(false);
  });

  it("recommends steps when the issue description is edited", async () => {
    mockRecommendStepsInvoke.mockResolvedValue({
      results: [new Result({ id: "rec", success: true, executed: true, steps: [] })],
    });
    const param = minimalExecution({
      issue: { opened: false, descriptionEdited: true },
      labels: { isRelease: false, isQuestion: false, isHelp: false },
    });

    const results = await createUseCase().invoke(param);

    expect(mockRecommendStepsInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }));
    expect(results.some((result) => result.id === "rec")).toBe(true);
  });

  it('authorizes the projected actor before member-only issue recommendations', async () => {
    const authorization = {
      isActorAllowedToModifyFiles: jest.fn(),
      isActorAllowedToUseMemberOnlyAutomation: jest.fn().mockResolvedValue(true),
    };
    const param = minimalExecution({
      actor: 'alice',
      issue: { opened: true },
      ai: new Ai('', 'model', true, [], false, 'low', 20),
    });

    await createUseCase(authorization).invoke(param);

    expect(authorization.isActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith('alice');
    expect(authorization.isActorAllowedToModifyFiles).not.toHaveBeenCalled();
    expect(mockRecommendStepsInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }));
  });

  it('suppresses member-only issue recommendations when authorization is denied', async () => {
    const authorization = {
      isActorAllowedToModifyFiles: jest.fn(),
      isActorAllowedToUseMemberOnlyAutomation: jest.fn().mockResolvedValue(false),
    };
    const param = minimalExecution({
      actor: 'outsider',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
      ai: new Ai('', 'model', true, [], false, 'low', 20),
    });

    const results = await createUseCase(authorization).invoke(param);

    expect(authorization.isActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith('outsider');
    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
    expect(mockAnswerIssueHelpInvoke).not.toHaveBeenCalled();
    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(true);
  });

  it('applies the recommendation state patch returned by the recommendation workflow', async () => {
    mockRecommendStepsInvoke.mockResolvedValue({
      results: [new Result({
        id: 'RecommendStepsUseCase',
        success: true,
        executed: true,
        payload: { issueNumber: 8, implementationPlan },
      })],
      configurationPatch: {
        recommendationState: {
          issueDescriptionFingerprint: 'description-fingerprint',
          recommendationFingerprint: 'recommendation-fingerprint',
          implementationPlan,
          implementationPlanLocale: 'en-US',
        },
      },
    });
    const param = minimalExecution({
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
    });

    await createUseCase().invoke(param);

    expect(param.currentConfiguration.recommendationState).toEqual({
      issueDescriptionFingerprint: 'description-fingerprint',
      recommendationFingerprint: 'recommendation-fingerprint',
      implementationPlan,
      implementationPlanLocale: 'en-US',
    });
  });

  it("does not recommend steps for an unrelated issue edit", async () => {
    const param = minimalExecution({
      issue: { opened: false, descriptionEdited: false },
    });

    await createUseCase().invoke(param);

    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
  });

  it("posts a static welcome for a newly opened normal issue when no plan is available", async () => {
    const param = minimalExecution({
      tokenUser: "vypbot",
      eventName: "issues",
      inputs: { eventName: "issues", action: "opened" },
      issue: { opened: true },
      labels: { isRelease: false, isQuestion: false, isHelp: false },
      locale: { repository: 'es-ES', issue: 'es-ES', pullRequest: 'es-ES' },
    });

    const results = await createUseCase().invoke(param);

    expect(mockRecommendStepsInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8 }));
    expect(results.some((result) => result.id === "CopilotWelcomeUseCase")).toBe(true);
    expect(results.find((result) => result.id === "CopilotWelcomeUseCase")?.steps[0]).not.toContain('<!-- copilot:');
    expect(results.find((result) => result.id === "CopilotWelcomeUseCase")?.steps[0]).toContain(
      "Hola, soy **@vypbot**",
    );
  });

  it('does not let a malformed plan projection suppress the welcome fallback', async () => {
    mockRecommendStepsInvoke.mockResolvedValue({
      results: [new Result({
        id: 'RecommendStepsUseCase',
        success: true,
        executed: true,
        payload: { issueNumber: 0, recommendedSteps: '1. This cannot be published.' },
      })],
    });
    const param = minimalExecution({
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
    });

    const results = await createUseCase().invoke(param);

    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(true);
  });

  it('does not add a welcome when a replay finds an existing bot-owned plan', async () => {
    mockListIssueComments.mockResolvedValue([{
      id: 91,
      body: '<!-- copilot:publication schema="1" topic="plan" target="issue:8" key="implementation" source="issue-body:abcdef12" digest="abcdef12" -->',
      user: { login: 'vypbot' },
    }]);
    const param = minimalExecution({
      tokenUser: 'vypbot',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
    });

    const results = await createUseCase().invoke(param);

    expect(mockListIssueComments).toHaveBeenCalledWith(8);
    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(false);
  });

  it('does not add a welcome when a replay finds an existing bot-owned direct answer', async () => {
    mockListIssueComments.mockResolvedValue([{
      id: 92,
      body: '<!-- copilot:reply schema="1" target="issue:8" correlation="event:abcdef12" key="direct-answer" digest="abcdef12" -->',
      user: { login: 'vypbot' },
    }]);
    const param = minimalExecution({
      tokenUser: 'vypbot',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
      labels: { isQuestion: true },
    });

    const results = await createUseCase().invoke(param);

    expect(mockListIssueComments).toHaveBeenCalledWith(8);
    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(false);
  });

  it('does not add a welcome when a replay finds an existing bot-owned correlated welcome', async () => {
    const body = '<!-- copilot:reply schema="1" target="issue:8" correlation="event:abcdef12" key="copilot-welcome" digest="abcdef12" -->';
    mockListIssueComments.mockResolvedValue([{ id: 93, body, user: { login: 'vypbot' } }]);
    const param = minimalExecution({
      tokenUser: 'vypbot',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
    });

    const results = await createUseCase().invoke(param);

    expect(mockListIssueComments).toHaveBeenCalledWith(8);
    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(false);
  });

  it('treats a removed standalone welcome marker as inert', async () => {
    mockListIssueComments.mockResolvedValue([{
      id: 93, body: '<!-- copilot:welcome -->', user: { login: 'vypbot' },
    }]);
    const results = await createUseCase().invoke(minimalExecution({
      tokenUser: 'vypbot', eventName: 'issues', inputs: { action: 'opened' }, issue: { opened: true },
    }));

    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(true);
  });

  it('omits the optional welcome when historical publication cannot be verified', async () => {
    mockListIssueComments.mockRejectedValue(new Error('GitHub unavailable'));
    const param = minimalExecution({
      tokenUser: 'vypbot',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
    });

    const results = await createUseCase().invoke(param);

    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(false);
  });

  it("posts a static welcome when the initial help agent cannot answer", async () => {
    const param = minimalExecution({
      tokenUser: "vypbot",
      eventName: "issues",
      inputs: { eventName: "issues", action: "opened" },
      issue: { opened: true },
      labels: { isRelease: false, isQuestion: true, isHelp: false },
      locale: { repository: 'es-ES', issue: 'es-ES', pullRequest: 'es-ES' },
    });

    const results = await createUseCase().invoke(param);

    expect(mockAnswerIssueHelpInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8, questionOrHelp: true }));
    expect(results.some((result) => result.id === "CopilotWelcomeUseCase")).toBe(true);
    expect(results.find((result) => result.id === "CopilotWelcomeUseCase")?.steps[0]).toContain(
      "Hola, soy **@vypbot**",
    );
  });

  it("answers help for a newly opened question or help issue", async () => {
    mockAnswerIssueHelpInvoke.mockResolvedValue([
      new Result({
        id: "AnswerIssueHelpUseCase",
        success: true,
        executed: true,
        payload: { publication: { kind: 'direct-answer', answer: 'Use the documented webhook settings.' } },
      }),
    ]);
    const param = minimalExecution({
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
      labels: { isRelease: false, isQuestion: true, isHelp: false },
    });

    const results = await createUseCase().invoke(param);

    expect(mockAnswerIssueHelpInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 8, questionOrHelp: true }));
    expect(results.some((result) => result.id === "AnswerIssueHelpUseCase")).toBe(true);
    expect(results.some((result) => result.id === "CopilotWelcomeUseCase")).toBe(false);
  });

  it.each([
    ['release', { isRelease: true, isHotfix: false }],
    ['hotfix', { isRelease: false, isHotfix: true }],
  ])('leaves a newly opened %s issue to its feature-owned dashboard', async (_kind, labels) => {
    const param = minimalExecution({
      tokenUser: 'vypbot',
      eventName: 'issues',
      inputs: { action: 'opened' },
      issue: { opened: true },
      labels: { ...labels, isQuestion: true, isHelp: false },
    });

    const results = await createUseCase().invoke(param);

    expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
    expect(mockAnswerIssueHelpInvoke).not.toHaveBeenCalled();
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(results.some((result) => result.id === 'CopilotWelcomeUseCase')).toBe(false);
  });
  it('retains exact mapped field recovery before issue workflow enrichment',async()=>{
    const [result]=await createUseCase().invoke(minimalExecution({issueWorkflowAdmission:{status:'invalid',kind:'bugfix',missingHeadings:['VaultStadio Version']}}));
    expect(result.success).toBe(false);expect(result.errors[0]).toMatchObject({recovery:{id:'issue-workflow-admission-blocked',variables:{kind:'bugfix',fields:'["VaultStadio Version"]'}}});expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();expect(mockRecommendStepsInvoke).not.toHaveBeenCalled();
  });
  it('keeps legacy incomplete field evidence blocking without serializing invented facts',async()=>{
    const [result]=await createUseCase().invoke(minimalExecution({issueWorkflowAdmission:{status:'invalid',kind:'bugfix',missingHeadings:[]}}));
    expect(result.success).toBe(false);expect(result.errors[0]).toMatchObject({code:'configuration.invalid',recovery:undefined});expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled();
  });

  it.each(['bug', 'bugfix', 'priority: high'].flatMap(label => ['labeled', 'unlabeled'].map(action => [label, action])))(
    'reconciles the same backlog state without event-specific branch/model effects for %s/%s', async (label, action) => {
      const results = await createUseCase().invoke(minimalExecution({
        actor: 'maintainer', eventName: 'issues', inputs: { action },
        issueStartDecision: { started: false, branchRequired: true, sddRequired: false, helpRequired: false },
        issue: { labeled: action === 'labeled', labelAdded: label, opened: false }, labels: { isBug: true, isBugfix: true },
      }));
      expect(results.every(result => result.success)).toBe(true);
      expect(mockAssignMemberInvoke).toHaveBeenCalledTimes(1); expect(mockUpdateIssueTypeInvoke).toHaveBeenCalledTimes(1);
      expect(mockLinkIssueProjectInvoke).toHaveBeenCalledTimes(1); expect(mockCheckPriorityInvoke).toHaveBeenCalledTimes(1);
      expect(mockPrepareBranchesInvoke).not.toHaveBeenCalled(); expect(mockRemoveIssueBranchesInvoke).not.toHaveBeenCalled();
      expect(mockRemoveNotNeededInvoke).not.toHaveBeenCalled(); expect(mockDeployAddedInvoke).not.toHaveBeenCalled();
      expect(mockRecommendStepsInvoke).not.toHaveBeenCalled(); expect(mockAnswerIssueHelpInvoke).not.toHaveBeenCalled();
      expect(mockListIssueComments).not.toHaveBeenCalled();
    });

});
