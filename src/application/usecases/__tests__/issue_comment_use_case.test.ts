import { IssueCommentUseCase } from "../issue_comment_use_case";
import type { Execution } from "../../../data/model/execution";
import { Ai } from "../../../data/model/ai";
import { Result } from "../../../data/model/result";
import { renderApplicationErrorMarkdown } from "../../policies/application_error_presentation_policy";
import { resolveStaticApplicationErrorCatalog } from "../../policies/application_error_message_catalog";
import { doctorFixture } from './fixtures/runtime_doctor_fixture';
import type { BugbotContext } from "../steps/commit/bugbot/types";

jest.mock("../../../utils/logger", () => ({
  logInfo: jest.fn(),
}));

const mockCheckLanguageInvoke = jest.fn();
const mockDetectIntentInvoke = jest.fn();
const mockAutofixInvoke = jest.fn();
const mockThinkInvoke = jest.fn();
const mockRunBugbotAutofixCommitAndPush = jest.fn();
const mockRunUserRequestCommitAndPush = jest.fn();
const mockMarkFindingsResolved = jest.fn();

jest.mock(
  "../steps/issue_comment/check_issue_comment_language_use_case",
  () => ({
    ...jest.requireActual("../steps/issue_comment/check_issue_comment_language_use_case"),
    CheckIssueCommentLanguageUseCase: jest.fn().mockImplementation(() => ({
      invoke: mockCheckLanguageInvoke,
    })),
  }),
);

jest.mock("../steps/commit/bugbot/detect_bugbot_fix_intent_use_case", () => ({
  DetectBugbotFixIntentUseCase: jest.fn().mockImplementation(() => ({
    invoke: mockDetectIntentInvoke,
  })),
}));

jest.mock("../steps/commit/bugbot/bugbot_autofix_use_case", () => ({
  BugbotAutofixUseCase: jest.fn().mockImplementation(() => ({
    invoke: mockAutofixInvoke,
  })),
}));

const mockIsActorAllowedToModifyFiles = jest.fn();
const mockIsActorAllowedToUseMemberOnlyAutomation = jest.fn();

jest.mock(
  "../../../data/repository/organization/actor_authorization_repository",
  () => ({
    ActorAuthorizationRepository: jest.fn().mockImplementation(() => ({
      isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
      isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation,
    })),
  }),
);

jest.mock("../steps/commit/bugbot/bugbot_autofix_commit", () => ({
  runBugbotAutofixCommitAndPush: (...args: unknown[]) =>
    mockRunBugbotAutofixCommitAndPush(...args),
  runUserRequestCommitAndPush: (...args: unknown[]) =>
    mockRunUserRequestCommitAndPush(...args),
}));

const mockDoUserRequestInvoke = jest.fn();

jest.mock("../steps/commit/user_request_use_case", () => ({
  DoUserRequestUseCase: jest.fn().mockImplementation(() => ({
    invoke: mockDoUserRequestInvoke,
  })),
}));

jest.mock("../steps/commit/bugbot/mark_findings_resolved_use_case", () => ({
  markFindingsResolved: (...args: unknown[]) =>
    mockMarkFindingsResolved(...args),
}));

jest.mock("../steps/common/think_use_case", () => ({
  ThinkUseCase: jest.fn().mockImplementation(() => ({
    invoke: mockThinkInvoke,
  })),
}));

function mockContext(overrides: Partial<BugbotContext> = {}): BugbotContext {
  return {
    existingByFindingId: {},
    issueComments: [],
    canonicalPullRequest: null,
    selectionReason: 'none',
    coverage: { status: 'complete', sources: [] },
    eligibleResolutionIds: new Set(),
    previousFindingsBlock: "",
    prContext: null,
    unresolvedFindingsWithBody: [],
    ...overrides,
  };
}

function baseExecution(overrides: Partial<Execution> = {}): Execution {
  return {
    owner: "o",
    repo: "r",
    eventName: "issue_comment",
    issueNumber: 296,
    isIssue: true,
    isPullRequest: false,
    isPush: false,
    tokens: { token: "t" },
    issue: {
      isIssueComment: true,
      isIssue: false,
      commentBody: "@bot fix it",
      number: 296,
      commentId: 42,
    },
    pullRequest: {
      isPullRequestReviewComment: false,
      commentBody: "",
      number: 0,
    },
    commit: { branch: "feature/296-bugbot-autofix" },
    singleAction: { enabledSingleAction: false } as Execution["singleAction"],
    ai: new Ai("", "model", false, [], false, "low", 20),
    labels: {} as Execution["labels"],
    locale: { issue: "en", pullRequest: "en" } as Execution["locale"],
    sizeThresholds: {} as Execution["sizeThresholds"],
    branches: {} as Execution["branches"],
    release: {} as Execution["release"],
    hotfix: {} as Execution["hotfix"],
    issueTypes: {} as Execution["issueTypes"],
    workflows: {} as Execution["workflows"],
    project: {} as Execution["project"],
    currentConfiguration: {} as Execution["currentConfiguration"],
    previousConfiguration: undefined,
    tokenUser: "bot",
    inputs: undefined,
    debug: false,
    welcome: undefined,
    commitPrefixBuilder: "",
    commitPrefixBuilderParams: {},
    emoji: {} as Execution["emoji"],
    ...overrides,
  } as Execution;
}

describe("IssueCommentUseCase", () => {
  let useCase: IssueCommentUseCase;

  beforeEach(() => {
    useCase = new IssueCommentUseCase(
      {
        taskId: "CheckIssueCommentLanguageUseCase",
        invoke: mockCheckLanguageInvoke,
      },
      {
        taskId: "DetectBugbotFixIntentUseCase",
        invoke: mockDetectIntentInvoke,
      },
      { taskId: "ThinkUseCase", invoke: mockThinkInvoke },
      { taskId: "BugbotAutofixUseCase", invoke: mockAutofixInvoke },
      { taskId: "DoUserRequestUseCase", invoke: mockDoUserRequestInvoke },
      {
        isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
        isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation,
      },
      {
        execute: jest.fn(),
        getAuthenticatedUserDetails: jest.fn(),
        fetch: jest.fn(),
        configureAuthor: jest.fn(),
        stageAll: jest.fn(),
        stagePaths: jest.fn(),
        commit: jest.fn(),
        push: jest.fn(),
      },
      undefined, undefined, undefined, undefined, undefined, undefined,
      { linkedBranches: { getLinkedBranch: jest.fn(async (_issue: number, branch: string) => ({ name: branch, headSha: 'a'.repeat(40) })) },
        pullRequests: { getPullRequest: jest.fn().mockResolvedValue({ number: 42, state: 'open', draft: false,
          baseRepository: { owner: 'o', name: 'r' }, headRepositoryOwner: 'o', headRepositoryName: 'r',
          headRef: 'feature/296-bugbot-autofix', headSha: 'a'.repeat(40) }) } },
    );
    mockIsActorAllowedToModifyFiles.mockReset().mockResolvedValue(true);
    mockIsActorAllowedToUseMemberOnlyAutomation.mockReset().mockResolvedValue(true);
    mockCheckLanguageInvoke.mockReset().mockResolvedValue([
      new Result({
        id: "CheckIssueCommentLanguageUseCase",
        success: true,
        executed: true,
        steps: [],
      }),
    ]);
    mockDetectIntentInvoke.mockReset();
    mockAutofixInvoke.mockReset();
    mockThinkInvoke.mockReset().mockResolvedValue([
      new Result({
        id: "ThinkUseCase",
        success: true,
        executed: true,
        steps: [],
      }),
    ]);
    mockRunBugbotAutofixCommitAndPush
      .mockReset()
      .mockResolvedValue({ success: true, committed: true });
    mockRunUserRequestCommitAndPush
      .mockReset()
      .mockResolvedValue({ success: true, committed: true });
    mockMarkFindingsResolved.mockReset().mockResolvedValue([]);
    mockDoUserRequestInvoke.mockReset();
  });

  it('preserves the specific safe diagnostic for an invalid issue command before any effects', async () => {
    const invalidCommand = '/copilot recheck ' + Array.from({ length: 21 }, () => 'PRIVATE_OPERAND').join(' ');
    const results = await useCase.invoke(baseExecution({
      issue: { isIssueComment: true, isIssue: false, commentBody: invalidCommand,
        number: 296, commentId: 42 } as Execution['issue'],
    }));

    expect(results).toMatchObject([{ success: false, executed: false,
      errors: [{ code: 'validation.invalid-input', recovery: {
        id: 'comment-command-argument-count', variables: { command: 'recheck' },
      } }],
    }]);
    const reply = renderApplicationErrorMarkdown(results[0].errors[0],
      resolveStaticApplicationErrorCatalog('en-US').message);
    expect(reply).toContain('20');
    expect(reply).toContain('/copilot recheck');
    expect(reply).not.toContain('PRIVATE_OPERAND');
    expect(JSON.stringify(results)).not.toContain('PRIVATE_OPERAND');
    expect(mockCheckLanguageInvoke).not.toHaveBeenCalled();
    expect(mockDetectIntentInvoke).not.toHaveBeenCalled();
    expect(mockIsActorAllowedToModifyFiles).not.toHaveBeenCalled();
  });

  it('diagnoses incompatible SDD flags through the real issue route without evaluating the mutation gate', async () => {
    const fixture = doctorFixture();
    const continuation = jest.fn();
    const model = jest.fn();
    const mutation = jest.fn();
    const authorization = jest.fn();
    const capabilities: unknown[] = [
      { invoke: model }, { invoke: model }, { invoke: model }, { invoke: model },
      { invoke: model }, { isActorAllowedToModifyFiles: authorization,
        isActorAllowedToUseMemberOnlyAutomation: authorization },
      { execute: mutation }, undefined, undefined, undefined, undefined, undefined,
      { invoke: continuation },
    ];
    // Doctor is appended after existing optional readers. Preserve the forbidden
    // capabilities while allowing parent integration to retain its own readers.
    while (capabilities.length < IssueCommentUseCase.length - 1) capabilities.push(undefined);
    capabilities.push(fixture.ports);
    const routed = Reflect.construct(IssueCommentUseCase, capabilities) as IssueCommentUseCase;
    const execution = baseExecution({
      preBranchSdd: true, issueWorkflowProfile: { schemaVersion: 1, enabled: ['feature', 'help'] },
      branches: { development: 'develop' } as never,
      inputs: { repository: { id: 42 } } as never,
      issue: { isIssueComment: true, issueManagedBranches: false, commentBody: '/copilot doctor',
        commentAuthor: 'participant', number: 296, commentId: 42 } as never,
    });
    Object.defineProperty(execution, 'issueStartDecision', { get: () => { throw new Error('invalid mutation configuration'); } });
    const results = await routed.invoke(execution);
    expect(results[0]).toMatchObject({ id: 'IssueCommentUseCase.Doctor', success: true,
      payload: { doctor: { report: { checks: expect.arrayContaining([
        expect.objectContaining({ group: 'effective-configuration', state: 'blocked' }),
      ]) } } } });
    expect(fixture.ports.readRepository).toHaveBeenCalledTimes(1);
    expect(continuation).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
    expect(authorization).not.toHaveBeenCalled();
  });

  it('routes an active numbered SDD answer to issue continuation without a slash command', async () => {
    const continueIssue = jest.fn().mockResolvedValue([new Result({ id: 'sdd', success: true, executed: true })]);
    const routed = new IssueCommentUseCase(
      { invoke: jest.fn() } as never, { invoke: jest.fn() } as never,
      { invoke: jest.fn() } as never, { invoke: jest.fn() } as never,
      { invoke: jest.fn() } as never, { isActorAllowedToModifyFiles: jest.fn() } as never,
      {} as never, undefined, undefined, undefined, undefined, undefined,
      { invoke: continueIssue } as never,
    );
    const execution = baseExecution({
      issueStartDecision: { started: true, branchRequired: true, sddRequired: true, helpRequired: false },
      issue: { isIssueComment: true, commentBody: 'SDD Q1: Preserve the current API', commentAuthor: 'alice', number: 296 } as never,
    });
    await routed.invoke(execution);
    expect(continueIssue).toHaveBeenCalledWith(execution);
  });

  it("runs CheckIssueCommentLanguage and DetectBugbotFixIntent in order", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: false,
          isDoRequest: false,
          targetFindingIds: [],
        },
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockCheckLanguageInvoke).toHaveBeenCalledTimes(1);
    expect(mockDetectIntentInvoke).toHaveBeenCalledTimes(1);
    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
    expect(mockAutofixInvoke).not.toHaveBeenCalled();
  });

  it("binds the member-only authorization check to the issue execution context", async () => {
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);

    const results = await useCase.invoke(baseExecution({
      actor: "outsider",
      ai: new Ai("", "model", true, [], false, "low", 20),
    }));

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith(
      "o",
      "r",
      "outsider",
      "t",
    );
    expect(mockCheckLanguageInvoke).not.toHaveBeenCalled();
    expect(mockDetectIntentInvoke).not.toHaveBeenCalled();
    expect(mockThinkInvoke).not.toHaveBeenCalled();
    expect(results).toEqual([
      expect.objectContaining({ success: true, executed: false }),
    ]);
  });

  it("when intent has no payload, runs Think and skips autofix", async () => {
    mockDetectIntentInvoke.mockResolvedValue([]);

    const results = await useCase.invoke(baseExecution());

    expect(results.some((r) => r.id === "ThinkUseCase")).toBe(true);
    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
    expect(mockAutofixInvoke).not.toHaveBeenCalled();
    expect(mockRunBugbotAutofixCommitAndPush).not.toHaveBeenCalled();
  });

  it("when intent is not fix request, runs Think and skips autofix", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: false,
          isDoRequest: false,
          targetFindingIds: ["f1"],
        },
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
    expect(mockAutofixInvoke).not.toHaveBeenCalled();
  });

  it("when intent is fix request but no targets, runs Think and skips autofix", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: [],
        },
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
    expect(mockAutofixInvoke).not.toHaveBeenCalled();
  });

  it("when intent is fix request with targets and context, runs autofix and does not run Think", async () => {
    const context = mockContext();
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["finding-1"],
          context,
          branchOverride: "feature/296-bugbot-autofix",
        },
      }),
    ]);
    mockAutofixInvoke.mockResolvedValue([
      new Result({
        id: "BugbotAutofixUseCase",
        success: true,
        executed: true,
        steps: [],
      }),
    ]);

    const results = await useCase.invoke(baseExecution());

    expect(mockAutofixInvoke).toHaveBeenCalledTimes(1);
    expect(mockAutofixInvoke).toHaveBeenCalledWith(
      expect.objectContaining({
        targetFindingIds: ["finding-1"],
        userComment: "@bot fix it",
        context,
        branchOverride: "feature/296-bugbot-autofix",
      }),
    );
    expect(mockRunBugbotAutofixCommitAndPush).toHaveBeenCalledTimes(1);
    expect(mockMarkFindingsResolved).not.toHaveBeenCalled();
    expect(mockThinkInvoke).not.toHaveBeenCalled();
    expect(results.some((r) => r.id === "BugbotAutofixUseCase")).toBe(true);
  });

  it("when autofix succeeds but commit returns committed false, does not call markFindingsResolved", async () => {
    const context = mockContext();
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["f1"],
          context,
        },
      }),
    ]);
    mockAutofixInvoke.mockResolvedValue([
      new Result({
        id: "BugbotAutofixUseCase",
        success: true,
        executed: true,
        steps: [],
      }),
    ]);
    mockRunBugbotAutofixCommitAndPush.mockResolvedValue({ success: true, committed: false });

    await useCase.invoke(baseExecution());

    expect(mockRunBugbotAutofixCommitAndPush).toHaveBeenCalledTimes(1);
    expect(mockMarkFindingsResolved).not.toHaveBeenCalled();
  });

  it("when autofix returns failure, does not commit or mark resolved, does not run Think", async () => {
    const context = mockContext();
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["f1"],
          context,
        },
      }),
    ]);
    mockAutofixInvoke.mockResolvedValue([
      new Result({
        id: "BugbotAutofixUseCase",
        success: false,
        executed: true,
        steps: [],
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockRunBugbotAutofixCommitAndPush).not.toHaveBeenCalled();
    expect(mockMarkFindingsResolved).not.toHaveBeenCalled();
    expect(mockThinkInvoke).not.toHaveBeenCalled();
  });

  it("when autofix returns empty results array, does not commit or mark resolved", async () => {
    const context = mockContext();
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["f1"],
          context,
        },
      }),
    ]);
    mockAutofixInvoke.mockResolvedValue([]);

    const results = await useCase.invoke(baseExecution());

    expect(mockAutofixInvoke).toHaveBeenCalledTimes(1);
    expect(mockRunBugbotAutofixCommitAndPush).not.toHaveBeenCalled();
    expect(mockMarkFindingsResolved).not.toHaveBeenCalled();
    expect(mockThinkInvoke).not.toHaveBeenCalled();
    expect(results.filter((r) => r.id === "BugbotAutofixUseCase")).toHaveLength(
      0,
    );
  });

  it("when intent has fix request but no context, runs Think and skips autofix", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["f1"],
          context: undefined,
        },
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockAutofixInvoke).not.toHaveBeenCalled();
    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
  });

  it("aggregates results from language check, intent, and either autofix or Think", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: false,
          isDoRequest: false,
          targetFindingIds: [],
        },
      }),
    ]);

    const results = await useCase.invoke(baseExecution());

    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results[0].id).toBe("CheckIssueCommentLanguageUseCase");
    expect(results.some((r) => r.id === "DetectBugbotFixIntentUseCase")).toBe(
      true,
    );
    expect(results.some((r) => r.id === "ThinkUseCase")).toBe(true);
  });

  it("when do user request returns empty results array, does not commit", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: false,
          isDoRequest: true,
          targetFindingIds: [],
        },
      }),
    ]);
    mockDoUserRequestInvoke.mockResolvedValue([]);

    await useCase.invoke(baseExecution());

    expect(mockDoUserRequestInvoke).toHaveBeenCalledTimes(1);
    expect(mockRunUserRequestCommitAndPush).not.toHaveBeenCalled();
    expect(mockThinkInvoke).not.toHaveBeenCalled();
  });

  it("when do user request succeeds, calls runUserRequestCommitAndPush", async () => {
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: false,
          isDoRequest: true,
          targetFindingIds: [],
          branchOverride: "feature/296-bugbot-autofix",
        },
      }),
    ]);
    mockDoUserRequestInvoke.mockResolvedValue([
      new Result({
        id: "DoUserRequestUseCase",
        success: true,
        executed: true,
        steps: [],
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockDoUserRequestInvoke).toHaveBeenCalledTimes(1);
    expect(mockRunUserRequestCommitAndPush).toHaveBeenCalledTimes(1);
    expect(mockRunUserRequestCommitAndPush).toHaveBeenCalledWith(
      expect.objectContaining({ issueNumber: 296 }),
      expect.objectContaining({ branchOverride: "feature/296-bugbot-autofix" }),
      expect.anything(),
    );
    expect(mockThinkInvoke).not.toHaveBeenCalled();
  });

  it("when actor is not allowed to modify files, skips autofix and does not run DoUserRequest", async () => {
    mockIsActorAllowedToModifyFiles.mockResolvedValue(false);
    const context = mockContext();
    mockDetectIntentInvoke.mockResolvedValue([
      new Result({
        id: "DetectBugbotFixIntentUseCase",
        success: true,
        executed: true,
        steps: [],
        payload: {
          isFixRequest: true,
          isDoRequest: false,
          targetFindingIds: ["f1"],
          context,
        },
      }),
    ]);

    await useCase.invoke(baseExecution());

    expect(mockIsActorAllowedToModifyFiles).toHaveBeenCalledTimes(1);
    expect(mockIsActorAllowedToModifyFiles).toHaveBeenCalledWith(
      "o",
      "r",
      undefined,
      "t",
    );
    expect(mockAutofixInvoke).not.toHaveBeenCalled();
    expect(mockDoUserRequestInvoke).not.toHaveBeenCalled();
    expect(mockThinkInvoke).toHaveBeenCalledTimes(1);
  });

  it("reviews the exact PR diff for a general PR-conversation recheck command", async () => {
    const mockReview = jest.fn().mockResolvedValue([new Result({
      id: "review",
      success: true,
      executed: true,
    })]);
    const ordinary = { inspect: jest.fn().mockResolvedValue('ordinary'), rerun: jest.fn() };
    const routedUseCase = new IssueCommentUseCase(
      { invoke: mockCheckLanguageInvoke } as never,
      { invoke: mockDetectIntentInvoke } as never,
      { invoke: mockThinkInvoke } as never,
      { invoke: mockAutofixInvoke } as never,
      { invoke: mockDoUserRequestInvoke } as never,
      {
        isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
        isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation,
      },
      {} as never,
      undefined,
      { invoke: mockReview } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined,
      ordinary,
    );
    const execution = baseExecution({
      issueNumber: 362,
      isIssue: false,
      isPullRequest: true,
      issue: {
        ...baseExecution().issue,
        number: 362,
        commentBody: "/copilot recheck",
      } as never,
      pullRequest: {
        ...baseExecution().pullRequest,
        number: 362,
      } as never,
      inputs: {
        eventName: "issue_comment",
        issue: { number: 362, pull_request: { url: "https://api.github.com/repos/o/r/pulls/362" } },
      },
    });

    await routedUseCase.invoke(execution);

    expect(mockReview).toHaveBeenCalledWith(expect.objectContaining({
      target: expect.objectContaining({
        isPullRequest: true,
        pullRequestNumber: 362,
        headBranch: "",
      }),
      trigger: expect.objectContaining({ kind: "issue_comment" }),
    }));
    expect(mockDetectIntentInvoke).not.toHaveBeenCalled();
    expect(ordinary.inspect).toHaveBeenCalledTimes(1);
    expect(ordinary.rerun).not.toHaveBeenCalled();
  });

  it.each(['recheck', 'review', 'analyze', 'findings'])(
    'routes guarded PR-conversation /copilot %s through the required workflow', async command => {
    const guarded = { inspect: jest.fn().mockResolvedValue('guarded'),
      rerun: jest.fn().mockResolvedValue({ runUrl: 'https://github.com/o/r/actions/runs/50/attempts/2', gateObserved: true }) };
    const routedUseCase = new IssueCommentUseCase(
      { invoke: mockCheckLanguageInvoke } as never,
      { invoke: mockDetectIntentInvoke } as never,
      { invoke: mockThinkInvoke } as never,
      { invoke: mockAutofixInvoke } as never,
      { invoke: mockDoUserRequestInvoke } as never,
      { isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
        isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation },
      {} as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      guarded,
    );
    const execution = baseExecution({
      issueNumber: 362, isIssue: false, isPullRequest: true,
      issue: { ...baseExecution().issue, number: 362, commentBody: `/copilot ${command}` } as never,
      pullRequest: { ...baseExecution().pullRequest, number: 362 } as never,
      inputs: { eventName: 'issue_comment', issue: { number: 362,
        pull_request: { url: 'https://api.github.com/repos/o/r/pulls/362' } } },
    });

    const result = await routedUseCase.invoke(execution);

    expect(guarded.inspect).toHaveBeenCalledWith(expect.objectContaining({ pullNumber: 362 }));
    expect(guarded.rerun).toHaveBeenCalledWith(expect.objectContaining({ pullNumber: 362 }));
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ success: true })]));
    expect(mockDetectIntentInvoke).not.toHaveBeenCalled();
  });

  it.each([true, false])("binds description and branch-sync with optional recovery=%s", async withRecovery => {
    const mockRecovery = jest.fn().mockResolvedValue([]);
    const mockUpdateDescription = jest.fn().mockResolvedValue([new Result({
      id: "description",
      success: true,
      executed: true,
    })]);
    const mockSyncBranch = jest.fn().mockResolvedValue([new Result({
      id: "sync",
      success: true,
      executed: true,
    })]);
    const routedUseCase = new IssueCommentUseCase(
      { invoke: mockCheckLanguageInvoke } as never,
      { invoke: mockDetectIntentInvoke } as never,
      { invoke: mockThinkInvoke } as never,
      { invoke: mockAutofixInvoke } as never,
      { invoke: mockDoUserRequestInvoke } as never,
      {
        isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
        isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation,
      },
      {} as never,
      undefined,
      undefined,
      { invoke: mockUpdateDescription } as never,
      undefined,
      { invoke: mockSyncBranch } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      withRecovery ? { taskId: "recovery", invoke: mockRecovery } : undefined,
    );
    const descriptionExecution = baseExecution({
      actor: "alice",
      branches: { defaultBranch: "main" } as never,
      issue: { ...baseExecution().issue, commentBody: "/copilot description" } as never,
    });
    const syncExecution = baseExecution({
      actor: "alice",
      issue: { ...baseExecution().issue, commentBody: "/copilot sync-branch --from develop" } as never,
    });
    const missingBodyExecution = baseExecution({
      issue: { ...baseExecution().issue, commentBody: undefined } as never,
    });

    await routedUseCase.invoke(descriptionExecution);
    await routedUseCase.invoke(syncExecution);
    await routedUseCase.invoke(missingBodyExecution);

    if (withRecovery) {
      expect(mockRecovery).toHaveBeenCalledWith(expect.objectContaining({ recoveryOnly: true }));
      expect(mockRecovery.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateDescription.mock.invocationCallOrder[0]);
    } else {
      expect(mockRecovery).not.toHaveBeenCalled();
    }
    expect(mockUpdateDescription).toHaveBeenCalledTimes(1);
    expect(mockUpdateDescription).toHaveBeenCalledWith(expect.objectContaining({
      trigger: 'authorized-command',
      context: expect.objectContaining({ issueNumber: descriptionExecution.issueNumber }),
    }));
    expect(mockSyncBranch).toHaveBeenCalledTimes(1);
    expect(mockSyncBranch).toHaveBeenCalledWith({
      context: expect.objectContaining({
        conversationNumber: syncExecution.issue.number,
        repository: { owner: syncExecution.owner, name: syncExecution.repo },
      }),
      options: { dryRun: false, useAgent: true, parentOverride: "develop" },
    });
    mockRecovery.mockClear();
    mockUpdateDescription.mockClear();
    mockIsActorAllowedToModifyFiles.mockResolvedValueOnce(false);
    await routedUseCase.invoke(descriptionExecution);
    expect(mockRecovery).not.toHaveBeenCalled();
    expect(mockUpdateDescription).not.toHaveBeenCalled();

  });
});
