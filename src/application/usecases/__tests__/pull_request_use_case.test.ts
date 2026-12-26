import { DEFAULT_COPILOT_LIFECYCLE_LABELS } from '../../../domain/copilot_lifecycle';
import { PullRequestUseCase } from "../pull_request_use_case";
import type { Execution } from "../../../data/model/execution";
import { Result } from "../../../data/model/result";
import { Ai } from '../../../data/model/ai';

const mockLogError = jest.fn();
jest.mock("../../ports/logging_ports", () => ({
  logInfo: jest.fn(),
  logDebugInfo: jest.fn(),
  logError: (...args: unknown[]) => mockLogError(...args),
}));

const mockUpdateTitleInvoke = jest.fn();
const mockAssignMemberInvoke = jest.fn();
const mockAssignReviewersInvoke = jest.fn();
const mockLinkProjectInvoke = jest.fn();
const mockLinkIssueInvoke = jest.fn();
const mockSyncLabelsInvoke = jest.fn();
const mockCheckPriorityInvoke = jest.fn();
const mockUpdateDescriptionInvoke = jest.fn();
const mockCloseIssueInvoke = jest.fn();
const mockReviewPotentialProblemsInvoke = jest.fn();

function minimalExecution(overrides: Record<string, unknown> = {}): Execution {
  const defaultIssue = { number: -1, title: '', creator: '', desiredAssigneesCount: 0, issueManagedBranches: false };
  const defaultPullRequest = {
    number: 7,
    id: 'PR_node_7',
    title: 'Feature title',
    head: 'feature/review',
    action: "opened",
    isOpened: true,
    isMerged: false,
    isClosed: false,
    isSynchronize: false,
    body: '',
    base: 'develop',
    creator: 'alice',
    desiredAssigneesCount: 1,
    desiredReviewersCount: 1,
  };
  const defaultLabels = {
    isHotfix: false,
    isRelease: false,
    isBugfix: false,
    isBug: false,
    isFeature: false,
    isEnhancement: false,
    isDocs: false,
    isDocumentation: false,
    isChore: false,
    isMaintenance: false,
    isHelp: false,
    isQuestion: false,
    containsBranchedLabel: false,
    sizeLabels: [],
    priorityLabelOnIssue: undefined,
    priorityLabelOnIssueProcessable: false,
    priorityHigh: 'priority: high',
    priorityMedium: 'priority: medium',
    priorityLow: 'priority: low',
  };
  const base = {
    owner: 'org',
    repo: 'repo',
    issueNumber: -1,
    isPullRequest: true,
    eventName: 'pull_request',
    tokens: { token: 'token' },
    tokenUser: 'bot',
    locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
    commit: { branch: 'feature/review' },
    currentConfiguration: { parentBranch: 'develop' },
    branches: { development: 'develop', defaultBranch: 'main' },
    isIssue: false,
    issue: defaultIssue,
    pullRequest: defaultPullRequest,
    emoji: { emojiLabeledTitle: false, branchManagementEmoji: '' },
    release: { active: false },
    hotfix: { active: false },
    labels: defaultLabels,
    project: {
      getProjects: () => [],
      getProjectColumnIssueCreated: () => 'Todo',
      getProjectColumnPullRequestCreated: () => 'Review',
    },
    ai: new Ai('', 'model', false, [], false, 'low', 20),
    ...overrides,
  } as Record<string, unknown>;
  if (overrides.issue) base.issue = { ...defaultIssue, ...(overrides.issue as object) };
  if (overrides.pullRequest) base.pullRequest = { ...defaultPullRequest, ...(overrides.pullRequest as object) };
  if (overrides.labels) base.labels = { ...defaultLabels, ...(overrides.labels as object) };
  return base as unknown as Execution;
}

const workflowSteps = {
  updateTitle: { taskId: 'update-title', invoke: mockUpdateTitleInvoke },
  assignMemberToIssue: { taskId: 'assign-member', invoke: mockAssignMemberInvoke },
  assignReviewersToIssue: { taskId: 'assign-reviewers', invoke: mockAssignReviewersInvoke },
  linkPullRequestProject: { taskId: 'link-project', invoke: mockLinkProjectInvoke },
  linkPullRequestIssue: { taskId: 'link-issue', invoke: mockLinkIssueInvoke },
  syncSizeAndProgressLabels: { taskId: 'sync-labels', invoke: mockSyncLabelsInvoke },
  checkPriorityPullRequestSize: { taskId: 'check-priority', invoke: mockCheckPriorityInvoke },
  closeIssueAfterMerging: { taskId: 'close-issue', invoke: mockCloseIssueInvoke },
};

describe("PullRequestUseCase", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateTitleInvoke.mockResolvedValue([]);
    mockAssignMemberInvoke.mockResolvedValue([]);
    mockAssignReviewersInvoke.mockResolvedValue([]);
    mockLinkProjectInvoke.mockResolvedValue([]);
    mockLinkIssueInvoke.mockResolvedValue([]);
    mockSyncLabelsInvoke.mockResolvedValue([]);
    mockCheckPriorityInvoke.mockResolvedValue([]);
    mockUpdateDescriptionInvoke.mockResolvedValue([]);
    mockCloseIssueInvoke.mockResolvedValue([]);
    mockReviewPotentialProblemsInvoke.mockResolvedValue([]);
  });

  it("when PR is opened, runs update title, assign, link, sync, check priority", async () => {
    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
    );
    const param = minimalExecution({
      pullRequest: {
        isOpened: true,
        isSynchronize: false,
        isClosed: false,
        isMerged: false,
        action: "opened",
      },
    });
    await useCase.invoke(param);

    expect(mockUpdateTitleInvoke).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'pull-request',
      pullRequestNumber: 7,
    }));
    expect(mockAssignMemberInvoke).toHaveBeenCalledWith(expect.objectContaining({
      target: 'pull request', number: 7,
    }));
    expect(mockAssignReviewersInvoke).toHaveBeenCalledWith(expect.objectContaining({ pullRequestNumber: 7 }));
    expect(mockLinkProjectInvoke).toHaveBeenCalledWith(expect.objectContaining({
      contentType: 'pull request',
      contentNumber: 7,
    }));
    expect(mockLinkIssueInvoke).toHaveBeenCalledWith(expect.objectContaining({ pullRequestNumber: 7 }));
    expect(mockSyncLabelsInvoke).toHaveBeenCalledWith(expect.objectContaining({ pullRequestNumber: 7 }));
    expect(mockLinkProjectInvoke.mock.invocationCallOrder[0]).toBeLessThan(mockSyncLabelsInvoke.mock.invocationCallOrder[0]);
    expect(mockCheckPriorityInvoke).toHaveBeenCalledWith(expect.objectContaining({ contentNumber: 7 }));
    mockLinkIssueInvoke.mockResolvedValueOnce([]).mockResolvedValueOnce([new Result({ success: false })]);
    mockSyncLabelsInvoke.mockClear();
    mockUpdateDescriptionInvoke.mockClear();
    const blocked = await useCase.invoke(param);
    expect(blocked.some(result => !result.success)).toBe(true);
    expect(mockSyncLabelsInvoke).not.toHaveBeenCalled();
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    mockLinkIssueInvoke.mockClear();
    mockLinkIssueInvoke.mockResolvedValueOnce([new Result({ success: true, executed: true })]);
    await useCase.invoke(minimalExecution({ issueNumber: 42 }));
    expect(mockLinkIssueInvoke).toHaveBeenCalledTimes(1);
    expect(mockSyncLabelsInvoke).toHaveBeenCalledTimes(1);
  });

  it("reviews opened and synchronized PRs, but not label-only events", async () => {
    const reviewUseCase = {
      taskId: "DetectPotentialProblemsUseCase",
      invoke: mockReviewPotentialProblemsInvoke,
    };
    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      reviewUseCase,
    );

    await useCase.invoke(minimalExecution({
      pullRequest: { isOpened: true, isSynchronize: false, isClosed: false, isMerged: false, action: "opened" },
    }));
    await useCase.invoke(minimalExecution({
      pullRequest: { isOpened: false, isSynchronize: false, isClosed: false, isMerged: false, action: "labeled" },
    }));

    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
  });

  it('keeps the PAT-authored PR exception strictly analysis-only', async () => {
    const useCase = new PullRequestUseCase(
      { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
    );
    await useCase.reviewOnly(minimalExecution({ pullRequest: { action: 'opened' } }));
    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
    expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    expect(mockLinkIssueInvoke).not.toHaveBeenCalled();
    const pending = await useCase.reviewOnly(minimalExecution({ pullRequest: { body: '<!-- copilot:pr-issue-link:pending -->' } }));
    expect(pending[0].errors[0].code).toBe('workflow.stale');
    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
    await useCase.reviewOnly(minimalExecution({ eventName: 'pull_request_review' }));
    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
  });

  it('does not review a PAT-authored ready event without a required workflow attempt', async () => {
    const useCase = new PullRequestUseCase(
      { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
    );

    await useCase.reviewOnly(minimalExecution({
      pullRequest: { action: 'ready_for_review', isOpened: false },
    }));

    expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
    expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    expect(mockLinkIssueInvoke).not.toHaveBeenCalled();
  });

  it.each([true, false])('does not review an unprotected ready event when actor authorization is %s', async allowed => {
    const authorization = {
      isActorAllowedToModifyFiles: jest.fn(),
      isActorAllowedToUseMemberOnlyAutomation: jest.fn().mockResolvedValue(allowed),
    };
    const useCase = new PullRequestUseCase(
      { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
      authorization,
    );
    await useCase.invoke(minimalExecution({
      actor: 'alice',
      ai: new Ai('', 'model', true, [], false, 'low', 20),
      pullRequest: { action: 'ready_for_review', isOpened: false },
    }));
    expect(authorization.isActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith('alice');
    expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
    for (const invoke of [mockUpdateDescriptionInvoke, ...Object.values(workflowSteps).filter(step => step.invoke !== mockLinkIssueInvoke).map(step => step.invoke)]) {
      expect(invoke).not.toHaveBeenCalled();
    }
  });

  it('does not invoke the provider on a ready-for-review event', async () => {
    mockReviewPotentialProblemsInvoke.mockRejectedValue(new Error('private provider diagnostic'));
    const useCase = new PullRequestUseCase(
      { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
    );
    const results = await useCase.invoke(minimalExecution({
      pullRequest: { action: 'ready_for_review', isOpened: false },
    }));
    expect(results).toEqual([]);
    expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
  });

  it('authorizes the projected actor before member-only PR review', async () => {
    const authorization = {
      isActorAllowedToModifyFiles: jest.fn(),
      isActorAllowedToUseMemberOnlyAutomation: jest.fn().mockResolvedValue(true),
    };
    const useCase = new PullRequestUseCase(
      { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
      authorization,
    );
    const param = minimalExecution({
      actor: 'alice',
      ai: new Ai('', 'model', true, [], false, 'low', 20),
    });

    await useCase.invoke(param);

    expect(authorization.isActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith('alice');
    expect(authorization.isActorAllowedToModifyFiles).not.toHaveBeenCalled();
    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
    authorization.isActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);
    mockUpdateDescriptionInvoke.mockClear();
    await useCase.invoke(param);
    await useCase.invoke(minimalExecution({ ai: param.ai, pullRequest: { isOpened: false, isSynchronize: true, action: 'synchronize' } }));
    expect(mockReviewPotentialProblemsInvoke).toHaveBeenCalledTimes(1);
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    const unbound = new PullRequestUseCase({ taskId: 'description', invoke: mockUpdateDescriptionInvoke }, workflowSteps);
    await unbound.invoke(param);
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
  });

  it("when PR metadata is edited, normalizes only the title", async () => {
    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
      { taskId: "DetectPotentialProblemsUseCase", invoke: mockReviewPotentialProblemsInvoke },
    );
    const param = minimalExecution({
      pullRequest: {
        isOpened: false,
        isSynchronize: false,
        isClosed: false,
        isMerged: false,
        action: "edited",
      },
      ai: new Ai('', 'model', false, [], false, 'low', 20),
    });

    await useCase.invoke(param);

    expect(mockUpdateTitleInvoke).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'pull-request',
      pullRequestNumber: 7,
    }));
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
    expect(mockAssignMemberInvoke).not.toHaveBeenCalled();
  });

  it.each(['submitted', 'edited', 'dismissed'])(
    'does not run PR mutations for an %s review event',
    async action => {
      const useCase = new PullRequestUseCase(
        { taskId: 'UpdatePullRequestDescriptionUseCase', invoke: mockUpdateDescriptionInvoke },
        workflowSteps,
        { taskId: 'DetectPotentialProblemsUseCase', invoke: mockReviewPotentialProblemsInvoke },
      );

      const results = await useCase.invoke(minimalExecution({
        eventName: 'pull_request_review',
        pullRequest: { action, isOpened: false },
      }));

      expect(results).toEqual([]);
      expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
      expect(mockAssignMemberInvoke).not.toHaveBeenCalled();
      expect(mockAssignReviewersInvoke).not.toHaveBeenCalled();
      expect(mockLinkProjectInvoke).not.toHaveBeenCalled();
      expect(mockLinkIssueInvoke).not.toHaveBeenCalled();
      expect(mockSyncLabelsInvoke).not.toHaveBeenCalled();
      expect(mockCheckPriorityInvoke).not.toHaveBeenCalled();
      expect(mockCloseIssueInvoke).not.toHaveBeenCalled();
      expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
      expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
    },
  );

  it("when a PR opens in replace mode, calls UpdatePullRequestDescriptionUseCase", async () => {
    mockUpdateDescriptionInvoke.mockResolvedValue([
      new Result({ id: "desc", success: true, executed: true, steps: [] }),
    ]);

    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
    );
    const param = minimalExecution({
      pullRequest: {
        isOpened: true,
        isSynchronize: false,
        isClosed: false,
        isMerged: false,
        action: "opened",
      },
      ai: new Ai('', 'model', false, [], false, 'low', 20),
    });
    const results = await useCase.invoke(param);

    expect(mockUpdateDescriptionInvoke).toHaveBeenCalledWith(expect.objectContaining({
      trigger: 'automatic',
      context: expect.objectContaining({ issueNumber: -1 }),
    }));
    expect(results.some((r) => r.id === "desc")).toBe(true);
  });

  it("when PR is synchronize and ai description enabled, updates description", async () => {
    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
    );
    const param = minimalExecution({
      pullRequest: {
        isOpened: false,
        isSynchronize: true,
        isClosed: false,
        isMerged: false,
        action: "synchronize",
      },
      ai: new Ai('', 'model', false, [], false, 'low', 20),
    });
    await useCase.invoke(param);

    expect(mockUpdateDescriptionInvoke).toHaveBeenCalledWith(expect.objectContaining({ trigger: 'automatic' }));
  });

  it("when PR is closed and merged, calls CloseIssueAfterMergingUseCase", async () => {
    mockCloseIssueInvoke.mockResolvedValue([
      new Result({ id: "close", success: true, executed: true, steps: [] }),
    ]);

    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
    );
    const param = minimalExecution({
      pullRequest: {
        isOpened: false,
        isSynchronize: false,
        isClosed: true,
        isMerged: true,
        action: "closed",
      },
    });
    const results = await useCase.invoke(param);

    expect(mockCloseIssueInvoke).toHaveBeenCalledWith({ issueNumber: -1, pullRequestNumber: 7,
      completionLabels: { lifecycle: DEFAULT_COPILOT_LIFECYCLE_LABELS, protectedLabels: ['branched', 'SDD', 'contract-change'] } });
    expect(results.some((r) => r.id === "close")).toBe(true);
  });

  it("on error pushes a sanitized semantic failure result", async () => {
    mockLogError.mockClear();
    mockUpdateTitleInvoke.mockRejectedValue(new Error("secret-token"));

    const useCase = new PullRequestUseCase(
      { taskId: "UpdatePullRequestDescriptionUseCase", invoke: mockUpdateDescriptionInvoke },
      workflowSteps,
    );
    const param = minimalExecution();
    const results = await useCase.invoke(param);

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].steps).toContain("Unable to process the pull request.");
    expect(results[0].errors).toHaveLength(1);
    expect(results[0].errors[0]).toEqual(
      new Error("Unable to process the pull request."),
    );
    expect(JSON.stringify(results)).not.toContain("secret-token");
    expect(mockLogError).toHaveBeenCalledWith(
      new Error("Unable to process the pull request."),
    );
    expect(JSON.stringify(mockLogError.mock.calls)).not.toContain(
      "secret-token",
    );
  });
});


describe('merged PR synchronization recommendation retirement', () => {
  beforeEach(() => { jest.clearAllMocks(); mockCloseIssueInvoke.mockResolvedValue([]); });
  it.each([true, false])('runs native retirement after closure reconciliation, including retained partial failure (%s)', async success => {
    mockCloseIssueInvoke.mockResolvedValue([new Result({ id: 'close', success, executed: true })]);
    const retire = { taskId: 'retire', invoke: jest.fn(async () => {
      expect(mockCloseIssueInvoke).toHaveBeenCalledTimes(1);
      return [new Result({ id: 'retire', success: true, executed: true })];
    }) };
    jest.clearAllMocks();
    for (const invoke of [mockUpdateTitleInvoke, mockUpdateDescriptionInvoke, mockReviewPotentialProblemsInvoke, mockLinkIssueInvoke]) invoke.mockResolvedValue([]);
    const useCase = new PullRequestUseCase({ taskId: 'description', invoke: mockUpdateDescriptionInvoke }, { ...workflowSteps, retireBranchSync: retire });
    const results = await useCase.invoke(minimalExecution({ issueNumber: 42, pullRequest: { isOpened: false, isClosed: true, isMerged: true, action: 'closed' } }));
    expect(retire.invoke).toHaveBeenCalledWith({ issueNumber: 42, locale: 'en-US', trustedBotLogin: 'bot' });
    expect(results.map(r => r.id)).toEqual(['close', 'retire']); expect(results[0].success).toBe(success);
  });
  it('does not retire recommendations for an unmerged closed PR', async () => {
    const retire = { taskId: 'retire', invoke: jest.fn().mockResolvedValue([]) };
    jest.clearAllMocks();
    for (const invoke of [mockUpdateTitleInvoke, mockUpdateDescriptionInvoke, mockReviewPotentialProblemsInvoke, mockLinkIssueInvoke]) invoke.mockResolvedValue([]);
    const useCase = new PullRequestUseCase({ taskId: 'description', invoke: mockUpdateDescriptionInvoke }, { ...workflowSteps, retireBranchSync: retire });
    await useCase.invoke(minimalExecution({ issueNumber: 42, pullRequest: { isOpened: false, isClosed: true, isMerged: false, action: 'closed' } }));
    expect(retire.invoke).not.toHaveBeenCalled();
  });
  it.each(['synchronize', 'ready_for_review', 'edited'])('recovers pending linkage before ordinary %s work and stops on failure', async action => {
    jest.clearAllMocks();
    for (const invoke of [mockUpdateTitleInvoke, mockUpdateDescriptionInvoke, mockReviewPotentialProblemsInvoke, mockLinkIssueInvoke]) invoke.mockResolvedValue([]);
    const useCase = new PullRequestUseCase({ taskId: 'description', invoke: mockUpdateDescriptionInvoke },
      workflowSteps, { taskId: 'review', invoke: mockReviewPotentialProblemsInvoke });
    const failed = [new Result({ success: false, executed: true, steps: ['Retained recovery state'] })];
    mockLinkIssueInvoke.mockResolvedValueOnce(failed);
    const execution = minimalExecution({ pullRequest: { action, isOpened: false, isSynchronize: action === 'synchronize' } });
    expect(await useCase.invoke(execution)).toEqual(failed);
    expect(mockLinkIssueInvoke).toHaveBeenCalledWith(expect.objectContaining({ recoveryOnly: true }));
    expect(mockUpdateDescriptionInvoke).not.toHaveBeenCalled();
    expect(mockUpdateTitleInvoke).not.toHaveBeenCalled();
    expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
    await useCase.invoke(execution);
    if (action === 'ready_for_review') {
      expect(mockLinkIssueInvoke).toHaveBeenCalledTimes(2);
      expect(mockReviewPotentialProblemsInvoke).not.toHaveBeenCalled();
      return;
    }
    const next = action === 'edited' ? mockUpdateTitleInvoke : mockReviewPotentialProblemsInvoke;
    expect(next.mock.invocationCallOrder[0]).toBeGreaterThan(mockLinkIssueInvoke.mock.invocationCallOrder[1]);
  });

});
