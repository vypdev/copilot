import type { BugbotVerificationAuthority } from '../../../../../domain/bugbot/verification_receipt';
import type { BugbotShadowVerificationPort } from '../../../../ports/bugbot_shadow_verification_ports';
import type { AgentConfiguration } from '../../../../../domain/agent';
import { PullRequestReviewOperationError } from '../../../../ports/pull_request_review_errors';
import { ApplicationError } from '../../../../errors/application_error';
/**
 * Unit tests for DetectPotentialProblemsUseCase (bugbot on push).
 * Covers: skip when OpenCode/issue missing, prompt with/without previous findings,
 * new findings (add/update issue and PR comments), resolved_findings, errors.
 */

import { DetectPotentialProblemsUseCase } from "../detect_potential_problems_use_case";
import { PullRequestReviewCommentCommandRepository } from "../../../../../data/repository/pull_request/pull_request_review_comment_command_repository";
import { Ai } from "../../../../../data/model/ai";
import type { Execution } from "../../../../../data/model/execution";
import {
  buildFindingFingerprint,
  buildSemanticFindingFingerprint,
} from "../../../../../domain/bugbot/finding_identity";
import { buildMarker } from '../../../../policies/bugbot_finding_marker_policy';
import type { BugbotFinding } from '../../../../../domain/bugbot/finding';
import type { BugbotContextSource, BugbotSourceCoverage } from '../../../../../domain/bugbot/context';
import { projectBugbotReviewOperationContext } from '../bugbot/bugbot_review_operation_context';
import { buildCopilotEvidence } from '../../../../policies/copilot_evidence_policy';
import { catalogPlaceholders, catalogPluralCategories, type CatalogMessage } from '../../../../../domain/message_catalog';

jest.mock("@actions/github", () => {
  const actual =
    jest.requireActual<typeof import("@actions/github")>("@actions/github");
  return {
    ...actual,
    context: { ...actual.context, sha: undefined },
  };
});

jest.mock("../../../../../utils/logger", () => ({
  logInfo: jest.fn(),
  logError: jest.fn(),
  logDebugInfo: jest.fn(),
}));

const mockListIssueComments = jest.fn();
const mockAddComment = jest.fn();
const mockUpdateComment = jest.fn();

const mockFindExactHeadCandidateNumbers = jest.fn();
const mockListPullRequestReviewComments = jest.fn();
const mockGetPullRequestHeadSha = jest.fn();
const mockGetChangedFiles = jest.fn();
const mockGetFilesWithFirstDiffLine = jest.fn();
const mockGetFilesWithDiffLocations = jest.fn();
const mockGetReviewDiffSnapshot = jest.fn();
const mockCreateReviewWithComments = jest.fn();
const mockUpdatePullRequestReviewComment = jest.fn();
const mockResolvePullRequestReviewThread = jest.fn();
const mockUnresolvePullRequestReviewThread = jest.fn();
const mockListPullRequestReviews = jest.fn();
const mockUpdatePullRequestReview = jest.fn();

const mockAskAgent = jest.fn();
const mockPublishTelemetry = jest.fn();
const mockResolveCatalog = jest.fn();
let issueCoverageOverride: BugbotSourceCoverage | undefined;
let providerDraft = false;

function completeCoverage(source: BugbotContextSource, items: number) {
  return {
    source,
    status: 'complete' as const,
    pagesFetched: items > 0 ? 1 : 0,
    itemsFetched: items,
    itemsRetained: items,
    omittedItems: 0,
    truncatedItems: 0,
    limitReached: false,
  };
}

function markerFor(finding: BugbotFinding, resolved = false): string {
  return buildMarker(
    finding.id,
    resolved,
    buildFindingFingerprint(finding),
    buildSemanticFindingFingerprint(finding),
  );
}

function baseParam(overrides: Record<string, unknown> = {}): Execution {
  return {
    owner: "owner",
    repo: "repo",
    issueNumber: 42,
    tokenUser: "bot",
    tokens: { token: "token" },
    locale: { repository: "en-US", issue: "en-US", pullRequest: "en-US" },
    commit: { branch: "feature/42-add-feature" },
    currentConfiguration: { parentBranch: "develop" },
    branches: { development: "develop" },
    ai: new Ai(
      "http://localhost:4096",
      "opencode/model",
      false,
      [],
      false,
      "low",
      20,
    ),
    ...overrides,
  } as unknown as Execution;
}

function invokeUseCase(useCase: DetectPotentialProblemsUseCase, source: Execution) {
  return useCase.invoke(projectBugbotReviewOperationContext(source));
}

describe("DetectPotentialProblemsUseCase", () => {
  let useCase: DetectPotentialProblemsUseCase;
  let testBaseSha: string | undefined;
  let testLiveBaseSha: string | undefined;
  let mockSourceBoundRead: jest.Mock;
  let createUseCase: (verifier?: BugbotShadowVerificationPort, profile?: AgentConfiguration, authority?: BugbotVerificationAuthority) => DetectPotentialProblemsUseCase;

  beforeEach(() => {
    testBaseSha = undefined;
    testLiveBaseSha = undefined;
    providerDraft = false;
    const rulesPort = { loadRules: jest.fn().mockResolvedValue([]) };
    const mockListPullRequestReviewThreadStates = jest.fn().mockResolvedValue({});
    const issueComments = {
      addComment: (
        issueNumber: number,
        body: string,
        options?: { commitSha?: string },
      ) => mockAddComment('owner', 'repo', issueNumber, body, 'token', options),
      updateComment: (
        issueNumber: number,
        commentId: number,
        body: string,
        options?: { commitSha?: string },
      ) => mockUpdateComment(
        'owner',
        'repo',
        issueNumber,
        commentId,
        body,
        'token',
        options,
      ),
    };
    const pullRequestComments = {
      createReviewWithComments: (
        pullRequestNumber: number,
        commitId: string,
        body: string,
        comments: Parameters<PullRequestReviewCommentCommandRepository['createReviewWithComments']>[5],
      ) => mockCreateReviewWithComments(
        'owner',
        'repo',
        pullRequestNumber,
        commitId,
        body,
        comments,
        'token',
      ),
      updatePullRequestReviewComment: (commentIdentity: string, body: string) =>
        mockUpdatePullRequestReviewComment('owner', 'repo', commentIdentity, body, 'token'),
      resolvePullRequestReviewThread: (pullRequestNumber: number, commentIdentity: string) =>
        mockResolvePullRequestReviewThread(
          'owner',
          'repo',
          pullRequestNumber,
          commentIdentity,
          'token',
        ),
      unresolvePullRequestReviewThread: (pullRequestNumber: number, commentIdentity: string) =>
        mockUnresolvePullRequestReviewThread(
          'owner',
          'repo',
          pullRequestNumber,
          commentIdentity,
          'token',
        ),
      listPullRequestReviewComments: (pullRequestNumber: number) =>
        mockListPullRequestReviewComments('owner', 'repo', pullRequestNumber, 'token'),
      listPullRequestReviews: (pullRequestNumber: number) =>
        mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'token'),
      updatePullRequestReview: (pullRequestNumber: number, reviewIdentity: string, body: string) =>
        mockUpdatePullRequestReview('owner', 'repo', pullRequestNumber, reviewIdentity, body, 'token'),
    };
    const readIdentity = async (pullRequestNumber: number) => ({
        number: pullRequestNumber,
        state: 'open' as const,
        draft: providerDraft,
        baseRepository: { owner: 'owner', name: 'repo', ...(testBaseSha ? { id: 17 } : {}) },
        ...(testBaseSha ? { baseSha: testBaseSha } : {}),
        headRepositoryOwner: 'owner',
        headRepositoryName: 'repo', baseRef: 'develop', changedFileCount: 1,
        headRef: 'feature/head',
        headSha: await mockGetPullRequestHeadSha(pullRequestNumber),
      });
    mockSourceBoundRead = jest.fn(async (pullRequestNumber: number) => ({
      ...await readIdentity(pullRequestNumber), baseRefSha: testLiveBaseSha ?? testBaseSha,
    }));
    const context = {
      getPullRequest: readIdentity,
      getSourceBoundPullRequest: mockSourceBoundRead,
      findOpenPullRequestsByExactHead: async (headOwner: string, headRef: string) => {
        const numbers = await mockFindExactHeadCandidateNumbers(headRef);
        return Promise.all(numbers.map(async (number: number) => ({
          number,
          state: 'open' as const,
          draft: providerDraft,
          baseRepository: { owner: 'owner', name: 'repo' },
          headRepositoryOwner: headOwner,
          headRef,
          headSha: await mockGetPullRequestHeadSha(number),
        })));
      },
      listIssueComments: async (issueNumber: number) => {
        const value = await mockListIssueComments('owner', 'repo', issueNumber, 'token');
        return {
          value,
          coverage: issueCoverageOverride ?? completeCoverage('issue-comments', value.length),
        };
      },
      listPullRequestReviewComments: async (pullRequestNumber: number) => {
        const value = await mockListPullRequestReviewComments(
          'owner',
          'repo',
          pullRequestNumber,
          'token',
        );
        return {
          value,
          coverage: completeCoverage('pull-request-comments', value.length),
        };
      },
      listPullRequestReviews: async (pullRequestNumber: number) => {
        const value = await mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'token');
        return { value, coverage: completeCoverage('pull-request-reviews', value.length) };
      },
      listPullRequestReviewThreadStates: async (pullRequestNumber: number) => {
        const value = await mockListPullRequestReviewThreadStates(
          'owner',
          'repo',
          pullRequestNumber,
          'token',
        );
        return {
          value,
          coverage: completeCoverage('review-threads', Object.keys(value).length),
        };
      },
      getReviewDiffSnapshot: async (pullRequestNumber: number) => {
        const value = await mockGetReviewDiffSnapshot(
          'owner',
          'repo',
          pullRequestNumber,
          'token',
        );
        return { value, coverage: completeCoverage('diff', value.changes.length) };
      },
      getPullRequestHeadSha: (pullRequestNumber: number) =>
        mockGetPullRequestHeadSha('owner', 'repo', pullRequestNumber, 'token'),
      getPullRequestReviewCommentBody: jest.fn().mockResolvedValue(null),
      loadRules: rulesPort.loadRules,
    };
    createUseCase = (verifier, profile, authority) => new DetectPotentialProblemsUseCase(
      {
        query: (request: {
          configuration: unknown;
          agentId: string;
          prompt: string;
          options?: unknown;
        }) =>
          Promise.resolve(mockAskAgent(
            request.configuration,
            request.agentId,
            request.prompt,
            request.options,
          )).then((response) => response && typeof response === 'object' && !Array.isArray(response)
            ? {
                outputLocale: 'en-US',
                ...partitionAttestation(request.prompt, response as Record<string, unknown>),
                ...response,
              }
            : response),
      },
      {
        context,
        publication: { issueComments, pullRequestComments },
        resolution: { issueComments, pullRequestComments },
        reconciliation: {
          snapshot: {
            listIssueComments: (issueNumber: number) =>
              mockListIssueComments('owner', 'repo', issueNumber, 'token'),
            listPullRequestReviewComments: pullRequestComments.listPullRequestReviewComments,
            listPullRequestReviewThreadStates: (pullRequestNumber: number) =>
              mockListPullRequestReviewThreadStates(
                'owner',
                'repo',
                pullRequestNumber,
                'token',
              ),
            listPullRequestReviews: (pullRequestNumber: number) =>
              mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'token'),
            getPullRequestHeadSha: context.getPullRequestHeadSha,
            navigationForPullRequest: () => ({
              pullRequestUrl: 'https://github.com/org/repo/pull/7',
              commitUrl: `https://github.com/org/repo/commit/${'a'.repeat(40)}`,
            }),
          },
          presentation: {
            comments: issueComments,
            updatePullRequestReview: (
              pullRequestNumber: number,
              reviewIdentity: string,
              body: string,
            ) => mockUpdatePullRequestReview(
              'owner',
              'repo',
              pullRequestNumber,
              reviewIdentity,
              body,
              'token',
            ),
          },
        },
      },
      { publish: mockPublishTelemetry },
      { resolve: (request) => mockResolveCatalog(request) },
      verifier,
      profile,
      authority,
    );
    useCase = createUseCase();
    mockListIssueComments.mockReset();
    mockAddComment.mockReset();
    mockUpdateComment.mockReset();
    mockFindExactHeadCandidateNumbers.mockReset();
    mockListPullRequestReviewComments.mockReset();
    mockGetPullRequestHeadSha.mockReset();
    mockGetChangedFiles.mockReset();
    mockGetFilesWithFirstDiffLine.mockReset();
    mockGetFilesWithDiffLocations.mockReset();
    mockGetReviewDiffSnapshot.mockReset().mockImplementation(async (...args: unknown[]) => ({
      changes: (await mockGetChangedFiles(...args)).map((change: { filename: string; status: string }) => ({
        additions: 0,
        deletions: 0,
        patch: "",
        ...change,
      })),
      filesWithFirstDiffLine: await mockGetFilesWithFirstDiffLine(...args),
      filesWithDiffLocations: await mockGetFilesWithDiffLocations(...args),
    }));
    mockCreateReviewWithComments.mockReset();
    mockUpdatePullRequestReviewComment.mockReset();
    mockResolvePullRequestReviewThread.mockReset();
    mockUnresolvePullRequestReviewThread.mockReset();
    mockListPullRequestReviews.mockReset().mockResolvedValue([]);
    mockUpdatePullRequestReview.mockReset().mockResolvedValue(undefined);
    mockAskAgent.mockReset();
    mockPublishTelemetry.mockReset();
    mockResolveCatalog.mockReset().mockImplementation(async (request) => ({
      requestedLocale: request.targetLocale,
      resolvedLocale: request.targetLocale,
      source: 'exact',
      messages: request.sourceCatalog.messages,
    }));
    issueCoverageOverride = undefined;

    mockListIssueComments.mockResolvedValue([]);
    mockListPullRequestReviewComments.mockResolvedValue([]);
    mockFindExactHeadCandidateNumbers.mockResolvedValue([]);
    mockGetChangedFiles.mockResolvedValue([]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([]);
    mockGetFilesWithDiffLocations.mockResolvedValue([]);
    mockGetPullRequestHeadSha.mockResolvedValue('a'.repeat(40));
  });

  it("returns empty results when the findings CLI is not configured", async () => {
    const param = baseParam({
      ai: new Ai("", "opencode/model", false, [], false, "low", 20, [], {
        findings: { provider: "opencode", model: "" },
        fixer: { provider: "opencode", model: "" },
      }),
    });

    const results = await invokeUseCase(useCase, param);

    expect(results).toHaveLength(0);
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
    expect(mockResolveCatalog).not.toHaveBeenCalled();
  });

  it('does not resolve presentation copy or mutate SCM in dry-run mode', async () => {
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });
    const param = baseParam();

    const results = await param.ai.withBugbotReviewConfiguration(
      { publicationMode: 'dry-run' },
      () => invokeUseCase(useCase, param),
    );

    expect(results[0].payload).toEqual(expect.objectContaining({ dryRun: true }));
    expect(mockResolveCatalog).not.toHaveBeenCalled();
    expect(mockAddComment).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  describe('shadow finding lifecycle through the normal review entrypoint', () => {
    const head = 'a'.repeat(40);
    const profile: AgentConfiguration = { provider: 'codex', model: 'gpt-6.1-sol', effort: 'xhigh' };
    const candidate = { id: 'candidate-first', title: 'Incorrect effective value', file: 'src/bar.ts', line: 5,
      description: 'Detector reasoning must stay separate.', severity: 'high' };
    const technicalFailure = { status: 'technical-failure', reason: 'fixture-failure' } as const;
    const pr = (ai?: Ai) => baseParam({ ...(ai ? { ai } : {}), issueNumber: -1, isPullRequest: true, eventName: 'pull_request',
      inputs: { eventName: 'pull_request', pull_request: {} },
      pullRequest: { number: 100, head: 'feature/head', action: 'synchronize' } });

    beforeEach(() => {
      testBaseSha = 'b'.repeat(40);
      mockGetPullRequestHeadSha.mockResolvedValue(head);
      mockGetChangedFiles.mockResolvedValue([{ filename: 'src/bar.ts', status: 'modified' }]);
      mockGetFilesWithFirstDiffLine.mockResolvedValue([{ path: 'src/bar.ts', firstLine: 5 }]);
      mockGetFilesWithDiffLocations.mockResolvedValue([{ path: 'src/bar.ts', locations: [{ line: 5, side: 'RIGHT' }] }]);
      mockAskAgent.mockResolvedValue({ findings: [candidate], resolved_findings: [] });
    });

    const dryRun = (useCase: DetectPotentialProblemsUseCase, param = pr()) => param.ai.withBugbotReviewConfiguration(
      { publicationMode: 'dry-run' }, () => invokeUseCase(useCase, param),
    );

    it('pins the live target before an ordinary published PR review even when the stored base is older', async () => {
      testLiveBaseSha = 'c'.repeat(40);
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

      await invokeUseCase(useCase, pr());

      expect(mockSourceBoundRead).toHaveBeenCalledTimes(1);
      expect(mockSourceBoundRead).toHaveBeenCalledWith(100);
      expect(mockAskAgent).toHaveBeenCalledTimes(1);
      expect(mockSourceBoundRead.mock.invocationCallOrder[0])
        .toBeLessThan(mockAskAgent.mock.invocationCallOrder[0]);
    });

    it('does not pin the live target for an isolated dry-run review', async () => {
      testLiveBaseSha = 'c'.repeat(40);

      await dryRun(useCase);

      expect(mockSourceBoundRead).not.toHaveBeenCalled();
      expect(mockAskAgent).toHaveBeenCalledTimes(1);
    });

    it('inherits the exact resolved detector configuration and carries the pinned hypothesis only', async () => {
      const verify = jest.fn().mockResolvedValue(technicalFailure);
      const [result] = await dryRun(createUseCase({ verify }));
      const detector = mockAskAgent.mock.calls[0][0];
      expect(verify).toHaveBeenCalledWith({
        configuration: detector, review: expect.any(Object),
        candidate: { id: candidate.id, hypothesis: candidate.title, repository: { owner: 'owner', name: 'repo' },
          pullRequest: 100, headSha: head, baseSha: testBaseSha, allowBase: false, anchor: { path: candidate.file, line: 5, end: 5, side: 'RIGHT' } },
      });
      expect(result.payload).toMatchObject({ dryRun: true, bugbotShadowVerification: {
        resolvedModel: detector.model, verifier: { model: detector.model }, review: { headSha: head },
        detection: [{ partition: 1, partitionId: expect.any(String), wallMs: expect.any(Number), observed: 1, status: 'completed' }],
        origins: [{ partition: 1, disposition: 'prepared', candidateId: candidate.id }],
        candidates: [{ ordinaryPublication: 'individual', status: 'technical-failure' }],
      } });
    });

    it('honors the explicitly supplied profile only in dry-run and records a substitution without fallback', async () => {
      const verify = jest.fn().mockResolvedValue({ ...technicalFailure, reportedModel: 'unexpected-model' });
      const [result] = await dryRun(createUseCase({ verify }, profile));
      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify.mock.calls[0][0].configuration).toBe(profile);
      expect(mockAskAgent.mock.calls[0][0].model).not.toBe(profile.model);
      expect(result.payload).toMatchObject({ bugbotShadowVerification: {
        verifier: { model: profile.model, effort: 'xhigh' },
        candidates: [{ reason: 'reported-model-mismatch', reportedModel: 'unexpected-model' }],
      } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockUpdateComment).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    });

    it('uses the inherited profile in native publication and leaves the original draft intact after failure', async () => {
      await invokeUseCase(useCase, pr());
      const baseline = mockCreateReviewWithComments.mock.calls[0][5];
      mockCreateReviewWithComments.mockClear();
      const verify = jest.fn().mockRejectedValue(new Error('fixture interrupted'));
      const [result] = await invokeUseCase(createUseCase({ verify }, profile), pr());
      expect(verify.mock.calls[0][0].configuration.model).toBe(mockAskAgent.mock.calls[0][0].model);
      expect(mockCreateReviewWithComments.mock.calls[0][5]).toEqual(baseline);
      expect(result.payload).toMatchObject({ bugbotShadowVerification: {
        experimentalProfileRejected: true, candidates: [{ reason: 'verifier-unavailable' }],
      } });
    });

    const authority = { mode: 'enforced', policyDigest: 'e'.repeat(64), generation: 1,
      workflowId: 24, sourceAppId: 15368 } as const;
    const refuted = { status: 'verdict', verdict: 'refuted', reason: 'There is an effective guard.',
      missing: null, premises: [], citations: [{ kind: 'git', sha: head, receipt: 'first',
        path: candidate.file, first: 5, last: 5, textSha256: '1'.repeat(64) }] } as const;
    const confirmed = { ...refuted, verdict: 'confirmed', reason: 'The alternate path bypasses the guard.' } as const;

    it('preserves the prior result without writes when the live base advances after verification', async () => {
      const verify = jest.fn(async () => {
        testLiveBaseSha = 'c'.repeat(40);
        return confirmed;
      });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), pr());
      expect(verify).toHaveBeenCalledTimes(1);
      expect(result.payload).toMatchObject({ bugbotPublicationBlocked: true, bugbotTelemetry: { outcome: 'superseded' } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    });

    it('observes cancellation during the real detector call without retry, verification or publication', async () => {
      const controller = new AbortController(), verify = jest.fn();
      const param = pr();
      param.bugbotReviewSignal = controller.signal;
      mockAskAgent.mockImplementationOnce(() => {
        controller.abort();
        return { findings: [candidate], resolved_findings: [] };
      });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), param);
      expect(result.payload).toMatchObject({ bugbotPublicationBlocked: true, bugbotTelemetry: { outcome: 'failed' } });
      expect(mockAskAgent).toHaveBeenCalledTimes(1);
      expect(verify).not.toHaveBeenCalled();
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
    });

    it('withholds the completed receipt and later mutations after cancellation during publication', async () => {
      const controller = new AbortController(), verify = jest.fn().mockResolvedValue(confirmed);
      const param = pr();
      param.bugbotReviewSignal = controller.signal;
      mockCreateReviewWithComments.mockImplementationOnce(async () => { controller.abort(); return undefined; });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), param);
      expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
      expect(result.payload).toMatchObject({ bugbotPublicationBlocked: true, bugbotPublicationInterrupted: true,
        bugbotTelemetry: { outcome: 'failed' } });
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
    });

    it('stops before projection when cancellation arrives during post-publication freshness', async () => {
      const controller = new AbortController(), verify = jest.fn().mockResolvedValue(confirmed);
      const param = pr();
      param.bugbotReviewSignal = controller.signal;
      let readsAtCancellation = 0;
      mockGetPullRequestHeadSha.mockImplementation(async () => {
        if (mockCreateReviewWithComments.mock.calls.length > 0) {
          readsAtCancellation = mockListPullRequestReviewComments.mock.calls.length;
          controller.abort();
        }
        return head;
      });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), param);
      expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
      expect(result.payload).toMatchObject({ bugbotPublicationBlocked: true, bugbotPublicationInterrupted: true });
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockListPullRequestReviewComments).toHaveBeenCalledTimes(readsAtCancellation);
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
    });

    it('verifies a current-head replacement with exact locations on both diff sides', async () => {
      mockGetFilesWithDiffLocations.mockResolvedValue([{ path: candidate.file, locations: [
        { line: 5, side: 'LEFT' }, { line: 5, side: 'RIGHT' },
      ] }]);
      const verify = jest.fn().mockResolvedValue(refuted);
      const [result] = await dryRun(createUseCase({ verify }, undefined, authority), pr());
      expect(result.payload).toMatchObject({ bugbotShadowVerification: {
        candidates: [{ id: candidate.id, verdict: 'refuted', candidate: {
          anchor: { path: candidate.file, line: 5, end: 5, side: 'RIGHT' },
        } }],
        publicationSimulation: { status: 'complete', individual: [], inconclusive: [] },
      } });
      expect(verify).toHaveBeenCalledTimes(1);
      expect(Object.isFrozen(verify.mock.calls[0][0].candidate)).toBe(true);
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it('simulates enforcement after verification and promotes a confirmed overflow finding without writes', async () => {
      mockGetFilesWithDiffLocations.mockResolvedValue([{ path: 'src/bar.ts', locations: [
        { line: 5, side: 'RIGHT' }, { line: 6, side: 'RIGHT' }, { line: 7, side: 'RIGHT' },
      ] }]);
      mockAskAgent.mockResolvedValue({ findings: [candidate, { ...candidate, id: 'overflow', line: 6, title: 'Separate confirmed premise' },
        { ...candidate, id: 'unproven', line: 7, title: 'Incomplete premise' }] });
      const verify = jest.fn().mockResolvedValueOnce(refuted).mockResolvedValueOnce(confirmed).mockResolvedValueOnce({
        ...refuted, verdict: 'inconclusive', missing: 'The effective runtime was unavailable.',
      });
      const param = pr(new Ai('', 'fixture-model', false, [], false, 'low', 1));
      const [result] = await dryRun(createUseCase({ verify }, undefined, authority), param);
      expect(result.payload).toMatchObject({ dryRun: true, overflowCount: 2, bugbotShadowVerification: {
        publicationSimulation: { status: 'incomplete', individual: ['overflow'], overflow: 0,
          inconclusive: [{ id: 'unproven', missing: 'The effective runtime was unavailable.' }] },
      } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
    });

    it('uses the verified result as the mutation input only under trusted enforcement', async () => {
      testBaseSha = 'b'.repeat(40);
      const verify = jest.fn().mockResolvedValue(refuted);
      const param = pr();
      param.inputs!.repository = { id: 17 };
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), param);
      expect(result.success).toBe(true);
      expect(result.payload).toMatchObject({ bugbotVerificationPublication: {
        repositoryId: 17, pullNumber: 100, headSha: head, baseSha: testBaseSha, publication: 'verified',
      } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(result.payload).toMatchObject({ bugbotShadowVerification: { publicationSimulation: { status: 'complete', individual: [] } } });
    });

    it('produces an enforced receipt without writing findings or status to the evaluated PR', async () => {
      testBaseSha = 'b'.repeat(40);
      const verify = jest.fn().mockResolvedValue(confirmed);
      const param = pr();
      param.inputs!.repository = { id: 17 };
      const [result] = await param.ai.withBugbotReviewConfiguration({ publicationMode: 'dry-run' }, () =>
        createUseCase({ verify }, undefined, authority).invoke({
          ...projectBugbotReviewOperationContext(param), verificationOnly: true,
        }));
      expect(verify).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.payload).toMatchObject({ findingStates: { open: 1 }, bugbotVerificationPublication: {
        repositoryId: 17, pullNumber: 100, headSha: head, baseSha: testBaseSha,
        verification: 'complete', publication: 'verified',
      } });
      expect(buildCopilotEvidence({ eventName: 'pull_request', headSha: head, summary: 'verified',
        results: [result], bugbotNativeAttempt: { runId: 99, attempt: 1, repositoryId: 17,
          pullNumber: 100, baseSha: 'b'.repeat(40) } })?.verification?.receipt).toContain('copilot-bugbot-verification:v1');
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockUpdateComment).not.toHaveBeenCalled();
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    });

    it('rejects verification-only execution without both trusted authority and a verifier', async () => {
      const param = pr();
      const operation = { ...projectBugbotReviewOperationContext(param), verificationOnly: true as const };
      const verify = jest.fn().mockResolvedValue(confirmed);
      await expect(createUseCase({ verify }).invoke(operation)).rejects.toThrow('requires an enforced trusted producer');
      await expect(createUseCase(undefined, undefined, authority).invoke(operation)).rejects.toThrow('requires an enforced trusted producer');
      expect(verify).not.toHaveBeenCalled();
      expect(mockAskAgent).not.toHaveBeenCalled();
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it('withholds the receipt and every evaluated-PR write when B cannot decide', async () => {
      testBaseSha = 'b'.repeat(40);
      const verify = jest.fn().mockResolvedValue({ ...refuted, verdict: 'inconclusive',
        missing: 'The current source does not establish this premise.' });
      const param = pr();
      param.inputs!.repository = { id: 17 };
      const [result] = await param.ai.withBugbotReviewConfiguration({ publicationMode: 'dry-run' }, () =>
        createUseCase({ verify }, undefined, authority).invoke({
          ...projectBugbotReviewOperationContext(param), verificationOnly: true,
        }));
      expect(result.success).toBe(false);
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
    });

    it('preserves findings and the receipt when a ready PR becomes a draft during verification', async () => {
      testBaseSha = 'b'.repeat(40);
      const verify = jest.fn(async () => {
        providerDraft = true;
        return confirmed;
      });
      const param = pr();
      param.inputs!.repository = { id: 17 };
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), param);
      expect(verify).toHaveBeenCalledTimes(1);
      expect(result.payload).toMatchObject({ superseded: true, bugbotPublicationBlocked: true });
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
    });

    it.each(['disabled', 'shadow'] as const)('attests the ordinary review under trusted %s rollback', async mode => {
      testBaseSha = 'b'.repeat(40);
      const rollback = { ...authority, mode, generation: 2, policyDigest: 'd'.repeat(64) } as const;
      const verify = jest.fn().mockResolvedValue(technicalFailure);
      const param = pr();
      param.inputs!.repository = { id: 17 };
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

      const [result] = await invokeUseCase(createUseCase(mode === 'shadow' ? { verify } : undefined, undefined, rollback), param);

      expect(result.success).toBe(true);
      expect(verify).not.toHaveBeenCalled();
      expect(result.payload).toMatchObject({ bugbotVerificationPublication: {
        authority: rollback, repositoryId: 17, pullNumber: 100, headSha: head, baseSha: testBaseSha,
        coverage: 'complete', verification: 'complete', publication: 'verified', outcome: 'complete',
        findingStates: { open: 0, reopened: 0, verificationRequired: 0, unknown: 0 },
      } });
    });

    it('does not use a shadow refutation to attest an unobserved ordinary review', async () => {
      testBaseSha = 'b'.repeat(40);
      const rollback = { ...authority, mode: 'shadow', generation: 2 } as const;
      const param = pr();
      param.inputs!.repository = { id: 17 };
      const verify = jest.fn().mockResolvedValue(refuted);
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, rollback), param);

      expect(verify).toHaveBeenCalledTimes(1);
      expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
      expect(result.payload).toMatchObject({ bugbotShadowVerification: { publicationSimulation: { individual: [] } } });
      const publication = (result.payload as Record<string, unknown>).bugbotVerificationPublication;
      // A fixture with no persisted finding must not attest a clean review.
      expect(publication).toBeUndefined();
    });

    it('does not mint a rollback receipt or mutate SCM in dry-run', async () => {
      testBaseSha = 'b'.repeat(40);
      const rollback = { ...authority, mode: 'disabled', generation: 2 } as const;
      const param = pr();
      param.inputs!.repository = { id: 17 };
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });
      const [result] = await dryRun(createUseCase(undefined, undefined, rollback), param);

      expect(result.payload).toMatchObject({ dryRun: true });
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockUpdateComment).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReview).not.toHaveBeenCalled();
    });

    it('withholds a rollback receipt when the PR base changes at the same head', async () => {
      testBaseSha = 'b'.repeat(40);
      const rollback = { ...authority, mode: 'disabled', generation: 2 } as const;
      const param = pr();
      param.inputs!.repository = { id: 17 };
      mockAskAgent.mockImplementation(async () => {
        testBaseSha = 'c'.repeat(40);
        return { findings: [], resolved_findings: [] };
      });
      const [result] = await invokeUseCase(createUseCase(undefined, undefined, rollback), param);

      expect(result.payload).toMatchObject({ superseded: true });
      expect(result.payload).not.toHaveProperty('bugbotVerificationPublication');
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it('preserves the previous publication when only the PR base changes after verification', async () => {
      testBaseSha = 'b'.repeat(40);
      const verify = jest.fn(async () => {
        testBaseSha = 'c'.repeat(40);
        return refuted;
      });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), pr());
      expect(result.payload).toMatchObject({ superseded: true, bugbotPublicationBlocked: true });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
    });

    it('preserves the prior presentation when the enforced batch cannot be verified', async () => {
      const verify = jest.fn().mockResolvedValue(technicalFailure);
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), pr());
      expect(result.success).toBe(false);
      expect(result.payload).toMatchObject({ bugbotPublicationBlocked: true,
        bugbotShadowVerification: { publicationSimulation: { status: 'invalid' } } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
      expect(mockAddComment).not.toHaveBeenCalled();
      expect(mockUpdateComment).not.toHaveBeenCalled();
    });

    it.each(['fixed', 'obsolete'] as const)('allows a %s historical candidate to read the pinned base from a RIGHT anchor', async resolution => {
      testBaseSha = 'b'.repeat(40);
      mockListPullRequestReviewComments.mockResolvedValue([{
        id: 15, identity: 'PRRC_15', authorLogin: 'bot', path: candidate.file, line: 5,
        body: `## ${candidate.title}\n\n${markerFor(candidate)}`,
      }]);
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [{ id: candidate.id, resolution }] });
      const verify = jest.fn().mockResolvedValue(refuted);

      await dryRun(createUseCase({ verify }));

      expect(verify).toHaveBeenCalledWith(expect.objectContaining({
        candidate: expect.objectContaining({
          hypothesis: expect.stringContaining('is ' + resolution), allowBase: true, baseSha: testBaseSha,
          anchor: { path: candidate.file, line: 5, end: 5, side: 'RIGHT' },
        }),
      }));
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
    });

    it('requests independent evidence for a proposed historical close and preserves it when unproven', async () => {
      testBaseSha = 'b'.repeat(40);
      mockListPullRequestReviewComments.mockResolvedValue([{
        id: 15, identity: 'PRRC_15', authorLogin: 'bot', path: candidate.file, line: 5,
        body: `## ${candidate.title}\n\n${markerFor(candidate)}`,
      }]);
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [{ id: candidate.id, resolution: 'fixed' }] });
      const verify = jest.fn().mockResolvedValue({ ...refuted, verdict: 'inconclusive',
        missing: 'The effective caller was not proven.' });
      const [result] = await invokeUseCase(createUseCase({ verify }, undefined, authority), pr());
      expect(verify).toHaveBeenCalledWith(expect.objectContaining({ candidate: expect.objectContaining({
        hypothesis: expect.stringContaining('is fixed'), anchor: expect.objectContaining({ path: candidate.file, line: 5 }),
      }) }));
      expect(result.payload).toMatchObject({ contextCoverage: { status: 'partial' },
        bugbotShadowVerification: { publicationSimulation: { status: 'incomplete', resolutions: [] } } });
      expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
      expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
    });

    it('reports zero candidate sessions for a clean dry-run', async () => {
      mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });
      const verify = jest.fn();
      const [result] = await dryRun(createUseCase({ verify }));
      expect(verify).not.toHaveBeenCalled();
      expect(result.payload).toMatchObject({ bugbotShadowVerification: {
        origins: [], candidates: [], timing: { concurrency: 0, workflowWallMs: expect.any(Number) },
      } });
    });

    it('joins duplicate origins and observes overflow with one review-local identity', async () => {
      mockGetFilesWithDiffLocations.mockResolvedValue([{ path: 'src/bar.ts', locations: [{ line: 5, side: 'RIGHT' }, { line: 6, side: 'RIGHT' }] }]);
      mockAskAgent.mockResolvedValue({ findings: [candidate, { ...candidate, id: 'copy' },
        { ...candidate, id: 'discarded', title: 'Low confidence', confidence: 0.1 },
        { ...candidate, id: 'extra', title: 'A separate premise', line: 6 }] });
      const param = pr(new Ai('', 'fixture-model', false, [], false, 'low', 1));
      const verify = jest.fn().mockResolvedValue(technicalFailure);
      const [result] = await dryRun(createUseCase({ verify }), param);
      expect(verify).toHaveBeenCalledTimes(2);
      expect(verify.mock.calls[0][0].review).toBe(verify.mock.calls[1][0].review);
      expect(result.payload).toMatchObject({ bugbotShadowVerification: {
        origins: [
          { origin: '1:1', disposition: 'prepared', candidateId: candidate.id },
          { origin: '1:2', disposition: 'duplicate', candidateId: candidate.id },
          { origin: '1:3', disposition: 'confidence' },
          { origin: '1:4', disposition: 'prepared', candidateId: 'extra' },
        ],
        candidates: [{ id: candidate.id, ordinaryPublication: 'individual' }, { id: 'extra', ordinaryPublication: 'summary-only' }],
      } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it('marks the diagnostic superseded when the head changes during investigation', async () => {
      const verify = jest.fn(async () => {
        mockGetPullRequestHeadSha.mockResolvedValue('b'.repeat(40));
        return technicalFailure;
      });
      const [result] = await dryRun(createUseCase({ verify }));
      expect(result.payload).toMatchObject({ superseded: true, bugbotShadowVerification: {
        superseded: true, candidates: [{ id: candidate.id }],
      } });
      expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });
  });

  it("returns empty results when OpenCode is not configured (no model)", async () => {
    const param = baseParam({
      ai: new Ai(
        "http://localhost:4096",
        "",
        false,
        [],
        false,
        "low",
        20,
      ),
    });

    const results = await invokeUseCase(useCase, param);

    expect(results).toHaveLength(0);
    expect(mockAskAgent).not.toHaveBeenCalled();
  });

  it("returns empty results when issue number is -1", async () => {
    const param = baseParam({ issueNumber: -1 });

    const results = await invokeUseCase(useCase, param);

    expect(results).toHaveLength(0);
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
  });

  it('lets the PR event own review when a push preflight discovers an exact-head open PR', async () => {
    mockFindExactHeadCandidateNumbers.mockResolvedValue([17]);
    mockGetPullRequestHeadSha.mockResolvedValue('a'.repeat(40));
    const param = baseParam({
      eventName: 'push',
      inputs: { before: 'b'.repeat(40), after: 'a'.repeat(40) },
    });

    const results = await invokeUseCase(useCase, param);

    expect(results).toEqual([]);
    expect(mockFindExactHeadCandidateNumbers).toHaveBeenCalledWith('feature/42-add-feature');
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockListPullRequestReviewComments).not.toHaveBeenCalled();
    expect(mockGetReviewDiffSnapshot).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
    expect(mockPublishTelemetry).toHaveBeenCalledWith(expect.objectContaining({
      outcome: 'skipped',
      errorCategory: 'pull_request_ownership',
      pullRequestNumber: 17,
      contextSelectionReason: 'exact-head',
      contextCandidateBucket: '1',
      contextLogicalProviderReads: 1,
      contextRawProviderRequests: 1,
    }));
  });

  it('keeps a failed exact-head read failed before model or publication', async () => {
    const failure = new ApplicationError('provider.unavailable', 'Safe exact-head failure.', {
      recovery: { id: 'bugbot-exact-head-read-failed', variables: {
        operation: 'pulls.list', reason: 'http-503', permission: 'pull-requests-read',
      } },
    });
    mockFindExactHeadCandidateNumbers.mockRejectedValueOnce(failure);
    const results = await invokeUseCase(useCase, baseParam({
      eventName: 'push', inputs: { before: 'b'.repeat(40), after: 'a'.repeat(40) },
    }));
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ success: false, executed: true,
      errors: [{ code: 'provider.unavailable', recovery: { id: 'bugbot-exact-head-read-failed' } }] });
    expect(mockAskAgent).not.toHaveBeenCalled();
    expect(mockAddComment).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  it('skips draft pull requests when draft reviews are disabled', async () => {
    providerDraft = true;
    const results = await invokeUseCase(useCase, baseParam({
      issueNumber: -1,
      isPullRequest: true,
      eventName: 'pull_request',
      pullRequest: { number: 17, head: 'feature/head', action: 'opened' },
      inputs: { pull_request: { draft: true, head: { sha: 'a'.repeat(40) } } },
    }));

    expect(results[0]).toEqual(expect.objectContaining({ success: true, executed: false }));
    expect(results[0].payload).toEqual(expect.objectContaining({ skipped: 'draft' }));
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
  });

  it.each(['issue_comment', 'pull_request_review_comment'])('uses the live draft state when %s omits it', async eventName => {
    providerDraft = true;
    const results = await invokeUseCase(useCase, baseParam({
      isPullRequest: true, eventName,
      pullRequest: { number: 17, head: 'feature/head', action: 'created' },
      inputs: {},
    }));

    expect(results[0].payload).toEqual(expect.objectContaining({ skipped: 'draft' }));
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockListPullRequestReviewComments).not.toHaveBeenCalled();
    expect(mockGetReviewDiffSnapshot).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  it('reviews a live draft only when draft reviews are explicitly enabled', async () => {
    providerDraft = true;
    const operation = projectBugbotReviewOperationContext(baseParam({
      isPullRequest: true, eventName: 'issue_comment',
      pullRequest: { number: 17, head: 'feature/head', action: 'created' },
      inputs: {},
    }));
    const results = await useCase.invoke({
      ...operation,
      analysis: { ...operation.analysis, reviewConfiguration: { ...operation.analysis.reviewConfiguration, reviewDrafts: true } },
    });

    expect(results[0].success).toBe(true);
    expect(results[0].payload).not.toEqual(expect.objectContaining({ skipped: 'draft' }));
    expect(mockGetReviewDiffSnapshot).toHaveBeenCalledTimes(1);
  });

  it('uses a live ready state instead of a delayed event draft value', async () => {
    const results = await invokeUseCase(useCase, baseParam({
      isPullRequest: true, eventName: 'pull_request',
      pullRequest: { number: 17, head: 'feature/head', action: 'opened' },
      inputs: { pull_request: { draft: true, head: { sha: 'a'.repeat(40) } } },
    }));

    expect(results[0].success).toBe(true);
    expect(results[0].payload).not.toEqual(expect.objectContaining({ skipped: 'draft' }));
    expect(mockGetReviewDiffSnapshot).toHaveBeenCalledTimes(1);
  });

  it('skips a canonical draft selected by exact head before detail reads', async () => {
    providerDraft = true;
    mockFindExactHeadCandidateNumbers.mockResolvedValue([17]);
    const results = await invokeUseCase(useCase, baseParam({ eventName: 'workflow_dispatch' }));

    expect(results[0].payload).toEqual(expect.objectContaining({ skipped: 'draft' }));
    expect(mockListIssueComments).not.toHaveBeenCalled();
    expect(mockGetReviewDiffSnapshot).not.toHaveBeenCalled();
    expect(mockAskAgent).not.toHaveBeenCalled();
  });

  it('runs issue-only analysis without inferring a pull request branch', async () => {
    mockFindExactHeadCandidateNumbers.mockResolvedValue([]);
    mockAskAgent.mockResolvedValue({
      outputLocale: 'fr-FR',
      findings: [{ id: 'src/a.ts:1:test', title: 'Défaut', description: 'Description' }],
      resolved_findings: [],
    });
    const param = baseParam({
      eventName: 'issue_comment',
      commit: { branch: '' },
      locale: { issue: 'fr-FR', pullRequest: 'es-ES' },
      inputs: { eventName: 'issue_comment', repo: { owner: 'owner', repo: 'repo' } },
    });

    const results = await invokeUseCase(useCase, param);

    expect(results[0].success).toBe(true);
    expect(mockAskAgent).toHaveBeenCalledTimes(1);
    expect(mockAskAgent.mock.calls[0][2]).toContain('fr-FR');
    expect(mockResolveCatalog).toHaveBeenCalledWith(expect.objectContaining({ targetLocale: 'fr-FR' }));
    expect(mockAddComment).toHaveBeenCalledTimes(1);
  });

  it("returns a failure when askAgent returns null", async () => {
    mockAskAgent.mockResolvedValue(null);

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].errors[0].message).toContain("no potential-problem analysis");
    expect(mockAskAgent).toHaveBeenCalledTimes(1);
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("returns a failure when askAgent returns a string (non-object)", async () => {
    mockAskAgent.mockResolvedValue("plain text");

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].errors[0].message).toContain("no potential-problem analysis");
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("fails closed when the structured response has no findings array", async () => {
    mockAskAgent.mockResolvedValue({ other: "data" });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].errors?.[0].message).toContain("no potential-problem analysis");
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("rejects a mismatched output locale before publishing or resolving findings", async () => {
    mockAskAgent.mockResolvedValue({
      outputLocale: "fr-FR",
      findings: [{
        id: "src/foo.ts:10:possible-null",
        title: "Déréférencement nul possible",
        description: "La variable peut être nulle.",
      }],
      resolved_findings: ["existing-finding"],
    });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0]).toEqual(expect.objectContaining({ success: false, executed: true }));
    expect(results[0].errors[0]).toEqual(expect.objectContaining({
      code: "locale.output-invalid",
    }));
    expect(mockAddComment).not.toHaveBeenCalled();
    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
    expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    expect(mockUnresolvePullRequestReviewThread).not.toHaveBeenCalled();
  });

  it('does not resolve presentation copy for a branch review with no publication', async () => {
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);
    expect(results[0].executed).toBe(true);
    expect(results[0].steps?.[0]).toContain("no new findings, no resolved");
    expect(mockAddComment).not.toHaveBeenCalled();
    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(mockResolveCatalog).not.toHaveBeenCalled();
  });

  it('completes bounded partial analysis without claiming the target is clean', async () => {
    issueCoverageOverride = {
      ...completeCoverage('issue-comments', 200),
      status: 'partial',
      pagesFetched: 2,
      omittedItems: 1,
      limitReached: true,
    };
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

    const [result] = await invokeUseCase(useCase, baseParam());

    expect(result.success).toBe(true);
    expect(result.steps?.[0]).toContain('partial context coverage');
    expect(result.payload).toEqual(expect.objectContaining({
      contextCoverage: expect.objectContaining({ status: 'partial' }),
      bugbotTelemetry: expect.objectContaining({ outcome: 'partial', contextCoverageStatus: 'partial' }),
    }));
  });

  it("calls listIssueComments and askAgent with repo context and no previous block when no comments", async () => {
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

    await invokeUseCase(useCase, baseParam());

    expect(mockListIssueComments).toHaveBeenCalledWith(
      "owner",
      "repo",
      42,
      "token",
    );
    expect(mockAskAgent).toHaveBeenCalledTimes(1);
    const prompt = mockAskAgent.mock.calls[0][2];
    expect(prompt).toContain("Owner: owner");
    expect(prompt).toContain("Repository: repo");
    expect(prompt).toContain("feature/42-add-feature");
    expect(prompt).toContain("develop");
    expect(prompt).not.toContain("Previously reported issues");
  });

  it("when OpenCode returns one finding, adds comment on issue and does not update", async () => {
    const finding = {
      id: "src/foo.ts:10:possible-null",
      title: "Possible null dereference",
      description: "Variable x may be null here.",
    };
    mockAskAgent.mockResolvedValue({ findings: [finding] });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);
    expect(results[0].steps?.[0]).toContain("1 new/current finding");
    expect(mockAddComment).toHaveBeenCalledTimes(1);
    expect(mockAddComment).toHaveBeenCalledWith(
      "owner",
      "repo",
      42,
      expect.any(String),
      "token",
      undefined,
    );
    expect(mockAddComment.mock.calls[0][3]).toContain(
      "Possible null dereference",
    );
    expect(mockAddComment.mock.calls[0][3]).toContain("copilot-bugbot");
    expect(mockAddComment.mock.calls[0][3]).toContain(
      'finding_id:"src/foo.ts:10:possible-null"',
    );
    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  it("when OpenCode returns one finding and there is an open PR, creates review comments", async () => {
    const finding = {
      id: "src/bar.ts:5:missing-check",
      title: "Missing validation",
      description: "Add null check.",
      file: "src/bar.ts",
      line: 5,
    };
    mockAskAgent.mockResolvedValue({ outputLocale: 'fr-FR', findings: [finding] });
    mockResolveCatalog.mockImplementation(async request => {
      const frenchMessage = (message: CatalogMessage) => {
        const placeholders = [...new Set(catalogPlaceholders(message))].map(name => `{${name}}`).join(' ');
        const text = `Texte ${placeholders}`.trim();
        return typeof message === 'string'
          ? text
          : Object.fromEntries(catalogPluralCategories('fr-FR').map(category => [category, text]));
      };
      return {
        requestedLocale: request.targetLocale,
        resolvedLocale: request.targetLocale,
        source: 'dynamic',
        messages: Object.fromEntries(Object.entries(request.sourceCatalog.messages)
          .map(([id, message]) => [id, id === 'bugbot.snapshot.heading'
            ? 'Revue Bugbot' : frenchMessage(message as CatalogMessage)])),
      };
    });
    mockFindExactHeadCandidateNumbers.mockResolvedValue([100]);
    mockGetPullRequestHeadSha.mockResolvedValue('c'.repeat(40));
    mockGetChangedFiles.mockResolvedValue([
      { filename: "src/bar.ts", status: "modified" },
    ]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([
      { path: "src/bar.ts", firstLine: 5 },
    ]);
    mockGetFilesWithDiffLocations.mockResolvedValue([
      { path: "src/bar.ts", locations: [{ line: 5, side: "RIGHT" }] },
    ]);
    mockListPullRequestReviewComments.mockResolvedValue([]);

    await invokeUseCase(useCase, baseParam({
      locale: { issue: 'es-ES', pullRequest: 'fr-FR' },
    }));

    expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
    expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
      "owner",
      "repo",
      100,
      'c'.repeat(40),
      expect.stringContaining("## 🤖 Revue Bugbot"),
      expect.arrayContaining([
        expect.objectContaining({
          path: "src/bar.ts",
          line: 5,
          body: expect.stringContaining("Missing validation"),
        }),
      ]),
      "token",
    );
    expect(mockAskAgent.mock.calls[0][2]).toContain('fr-FR');
    expect(mockResolveCatalog).toHaveBeenCalledTimes(1);
    expect(mockResolveCatalog).toHaveBeenCalledWith(expect.objectContaining({ targetLocale: 'fr-FR' }));
  });

  it("fails presentation closed when an open PR has no trusted author bound", async () => {
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });
    mockFindExactHeadCandidateNumbers.mockResolvedValue([100]);
    mockGetPullRequestHeadSha.mockResolvedValue('c'.repeat(40));

    const results = await invokeUseCase(useCase, baseParam({ tokenUser: undefined }));

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].payload).toEqual(expect.objectContaining({
      reviewProjection: expect.objectContaining({
        errors: expect.arrayContaining([
          "The authenticated Bugbot identity is unavailable.",
        ]),
      }),
    }));
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("rejects an event PR whose provider head is already stale", async () => {
    const eventSha = "a".repeat(40);
    const currentSha = "b".repeat(40);
    mockGetPullRequestHeadSha.mockResolvedValue(currentSha);
    mockGetChangedFiles.mockResolvedValue([]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([]);

    const results = await invokeUseCase(useCase, baseParam({
      issueNumber: -1,
      isPullRequest: true,
      eventName: "pull_request",
      inputs: {
        eventName: "pull_request",
        pull_request: { head: { sha: eventSha } },
      },
      pullRequest: { number: 100, head: "feature/head", action: "synchronize" },
    }));

    expect(results[0].success).toBe(false);
    expect(mockAskAgent).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  it('freshness-C11: fails the completed zero-candidate analysis before publication with safe provider facts', async () => {
    mockGetChangedFiles.mockResolvedValue([{ filename: 'src/bar.ts', status: 'modified' }]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([{ path: 'src/bar.ts', firstLine: 5 }]);
    mockGetFilesWithDiffLocations.mockResolvedValue([{ path: 'src/bar.ts', firstLine: 5, lines: [5] }]);
    const failure = new PullRequestReviewOperationError('get-head-sha', { providerStatus: 403, providerReference: 'AB12:CD34' });
    failure.message = 'PRIVATE_PROVIDER_RESPONSE';
    mockAskAgent.mockImplementation(async () => {
      mockGetPullRequestHeadSha.mockRejectedValueOnce(failure);
      return { findings: [], resolved_findings: [] };
    });
    const [result] = await invokeUseCase(useCase, baseParam({ issueNumber: -1, isPullRequest: true,
      eventName: 'pull_request', inputs: { eventName: 'pull_request', pull_request: {} },
      pullRequest: { number: 100, head: 'feature/head', action: 'synchronize' } }));
    expect(result.success).toBe(false);
    expect(result.errors[0]).toMatchObject({ code: 'authorization.denied', retryable: false,
      recovery: { id: 'bugbot-freshness-before-publication', variables: { operation: 'get-head-sha',
        providerStatus: 'http-403', providerReference: 'AB12:CD34', reason: 'provider-request-failed' } } });
    expect(mockAskAgent).toHaveBeenCalledTimes(1); expect(mockGetPullRequestHeadSha).toHaveBeenCalledTimes(2);
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled(); expect(mockAddComment).not.toHaveBeenCalled();
    expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled(); expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('PRIVATE_PROVIDER_RESPONSE');
  });

  it('freshness-C12: retains a completed finding write when the post-publication freshness read fails', async () => {
    mockGetChangedFiles.mockResolvedValue([{ filename: 'src/bar.ts', status: 'modified' }]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([{ path: 'src/bar.ts', firstLine: 5 }]);
    mockGetFilesWithDiffLocations.mockResolvedValue([{ path: 'src/bar.ts', locations: [{ line: 5, side: 'RIGHT' }] }]);
    mockAskAgent.mockResolvedValue({ findings: [{ id: 'freshness-finding', title: 'Missing validation',
      description: 'Validate this input.', file: 'src/bar.ts', line: 5 }], resolved_findings: [] });
    const published = jest.fn(async () => { mockGetPullRequestHeadSha.mockRejectedValueOnce(
      new PullRequestReviewOperationError('get-head-sha', { providerStatus: 503 })); });
    mockCreateReviewWithComments.mockImplementation(published); mockAddComment.mockImplementation(published);
    const [result] = await invokeUseCase(useCase, baseParam({ issueNumber: -1, isPullRequest: true,
      eventName: 'pull_request', inputs: { eventName: 'pull_request', pull_request: {} },
      pullRequest: { number: 100, head: 'feature/head', action: 'synchronize' } }));
    expect(result.success).toBe(false); expect(published).toHaveBeenCalledTimes(1);
    expect(result.errors[0]).toMatchObject({ code: 'provider.unavailable', retryable: true,
      recovery: { id: 'bugbot-freshness-after-publication', variables: { operation: 'get-head-sha',
        providerStatus: 'http-503', providerReference: 'unavailable', reason: 'provider-request-failed' } } });
    expect(mockAskAgent).toHaveBeenCalledTimes(1); expect(mockGetPullRequestHeadSha).toHaveBeenCalledTimes(3);
    expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled(); expect(mockResolvePullRequestReviewThread).not.toHaveBeenCalled();
    const persisted = mockCreateReviewWithComments.mock.calls[0][5];
    expect(persisted).toHaveLength(1);
    mockListPullRequestReviewComments.mockResolvedValue([{ id: 777, identity: 'PRRC_777', authorLogin: 'bot',
      body: persisted[0].body, path: 'src/bar.ts', line: 5 }]);
    mockCreateReviewWithComments.mockResolvedValue(undefined); mockAddComment.mockResolvedValue({ id: 888 });
    const readsBefore = mockGetPullRequestHeadSha.mock.calls.length;
    const [recovered] = await invokeUseCase(useCase, baseParam({ issueNumber: -1, isPullRequest: true,
      eventName: 'pull_request', inputs: { eventName: 'pull_request', pull_request: {} },
      pullRequest: { number: 100, head: 'feature/head', action: 'synchronize' } }));
    expect(recovered.success).toBe(true); expect(mockAskAgent).toHaveBeenCalledTimes(2);
    expect(mockGetPullRequestHeadSha.mock.calls.length).toBeGreaterThanOrEqual(readsBefore + 3);
    expect(mockCreateReviewWithComments.mock.calls.filter(args => args[5].length > 0)).toHaveLength(1);
  });

  it("discards analysis when the PR head changes while the agent is running", async () => {
    const analyzedSha = "a".repeat(40);
    const newerSha = "b".repeat(40);
    mockGetPullRequestHeadSha
      .mockResolvedValueOnce(analyzedSha)
      .mockResolvedValueOnce(newerSha);
    mockGetChangedFiles.mockResolvedValue([{ filename: "src/a.ts", status: "modified" }]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([{ path: "src/a.ts", firstLine: 1 }]);
    mockAskAgent.mockResolvedValue({ findings: [{
      id: "stale",
      title: "Stale finding",
      description: "Must never be published.",
      file: "src/a.ts",
      line: 1,
    }] });

    const results = await invokeUseCase(useCase, baseParam({
      issueNumber: -1,
      isPullRequest: true,
      eventName: "pull_request",
      inputs: { eventName: "pull_request", pull_request: {} },
      pullRequest: { number: 100, head: "feature/head", action: "synchronize" },
    }));

    expect(results[0].payload).toEqual(expect.objectContaining({ superseded: true }));
    expect(mockAskAgent).toHaveBeenCalledTimes(1);
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  it("when finding already has issue comment, updates instead of adding", async () => {
    const finding = {
      id: "existing-finding-id",
      title: "Existing problem",
      description: "Still there.",
    };
    mockListIssueComments.mockResolvedValue([
      {
        id: 999,
        body: `## Existing problem\n\nDetails.\n\n${markerFor(finding)}`,
        user: { login: "bot" },
      },
    ]);
    mockAskAgent.mockResolvedValue({ findings: [finding] });

    await invokeUseCase(useCase, baseParam());

    expect(mockUpdateComment).toHaveBeenCalledWith(
      "owner",
      "repo",
      42,
      999,
      expect.any(String),
      "token",
      undefined,
    );
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("when a previous unresolved finding exists, resolved_findings marks it fixed", async () => {
    mockListIssueComments.mockResolvedValue([
      {
        id: 888,
        body: `## Old bug\n\nDescription.\n\n${markerFor({ id: "old-bug-id", title: "Old bug", description: "Description." })}`,
        user: { login: "bot" },
      },
    ]);
    mockAskAgent.mockResolvedValue({
      findings: [],
      resolved_findings: [{ id: "old-bug-id", resolution: "fixed" }],
    });

    await invokeUseCase(useCase, baseParam());

    const prompt = mockAskAgent.mock.calls[0][2];
    expect(prompt).toContain("Previously reported issues");
    expect(prompt).toContain("old-bug-id");
    expect(prompt).toContain("Old bug");

    expect(mockUpdateComment).toHaveBeenCalledWith(
      "owner",
      "repo",
      42,
      888,
      expect.stringContaining("Resolved"),
      "token",
      undefined,
    );
    expect(mockUpdateComment.mock.calls[0][4]).toContain("resolved:true");
  });

  it('keeps an existing unresolved finding actionable when the agent returns no findings', async () => {
    mockListIssueComments.mockResolvedValue([
      {
        id: 889,
        body: `## Still open\n\nDescription.\n\n${markerFor({ id: "still-open", title: "Still open", description: "Description." })}`,
        user: { login: 'bot' },
      },
    ]);
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results[0].payload).toEqual(expect.objectContaining({
      findingStates: expect.objectContaining({ open: 1 }),
    }));
  });

  it("when the agent returns resolved_findings, updates the PR review comment to resolved", async () => {
    mockListIssueComments.mockResolvedValue([]);
    mockFindExactHeadCandidateNumbers.mockResolvedValue([50]);
    mockGetChangedFiles.mockResolvedValue([
      { filename: "src/a.ts", status: "modified" },
    ]);
    mockListPullRequestReviewComments.mockResolvedValue([
      {
        id: 777,
        identity: "PRRC_777",
        authorLogin: "bot",
        body: `## PR finding\n\n${markerFor({ id: "pr-finding", title: "PR finding", description: "Description." })}`,
        path: "src/a.ts",
        line: 1,
      },
    ]);
    mockAskAgent.mockResolvedValue({
      findings: [],
      resolved_findings: [{ id: "pr-finding", resolution: "fixed" }],
    });

    await invokeUseCase(useCase, baseParam());

    expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledWith(
      "owner",
      "repo",
      "PRRC_777",
      expect.stringContaining("resolved:true"),
      "token",
    );
    expect(mockResolvePullRequestReviewThread).toHaveBeenCalledWith(
      "owner",
      "repo",
      50,
      "PRRC_777",
      "token",
    );
    expect(
      mockUpdatePullRequestReviewComment.mock.invocationCallOrder[0],
    ).toBeLessThan(
      mockResolvePullRequestReviewThread.mock.invocationCallOrder[0],
    );
  });

  it("retains a resolved marker for retry when review-thread resolution fails", async () => {
    const { logError } = require("../../../../../utils/logger");
    mockListIssueComments.mockResolvedValue([]);
    mockFindExactHeadCandidateNumbers.mockResolvedValue([50]);
    mockGetChangedFiles.mockResolvedValue([
      { filename: "src/a.ts", status: "modified" },
    ]);
    mockListPullRequestReviewComments.mockResolvedValue([
      {
        id: 777,
        identity: "PRRC_777",
        authorLogin: "bot",
        body: `## PR finding\n\n${markerFor({ id: "pr-finding", title: "PR finding", description: "Description." })}`,
        path: "src/a.ts",
        line: 1,
      },
    ]);
    mockAskAgent.mockResolvedValue({
      findings: [],
      resolved_findings: [{ id: "pr-finding", resolution: "fixed" }],
    });
    mockResolvePullRequestReviewThread.mockRejectedValue(
      new Error("provider rejected secret-token"),
    );

    const results = await invokeUseCase(useCase, baseParam());

    expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledWith(
      'owner',
      'repo',
      'PRRC_777',
      expect.stringContaining('finding_resolution:"fixed"'),
      'token',
    );
    expect(results.some((result) => !result.success)).toBe(true);
    const visibleErrors = results
      .flatMap((result) => result.errors)
      .map((error) => error.message)
      .join("\n");
    expect(visibleErrors).toContain("stage=resolution");
    expect(visibleErrors).toContain("finding=pr-finding");
    expect(visibleErrors).toContain("operation=mark-resolved");
    expect(visibleErrors).not.toContain("secret-token");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("secret-token");
  });

  it("does not mark as resolved when a finding id is absent from resolved_findings", async () => {
    mockListIssueComments.mockResolvedValue([
      {
        id: 666,
        body: `## Unfixed\n\n${markerFor({ id: "unfixed-id", title: "Unfixed", description: "Description." })}`,
        user: { login: "bot" },
      },
    ]);
    mockAskAgent.mockResolvedValue({
      findings: [],
      resolved_findings: [], // does not include unfixed-id
    });

    await invokeUseCase(useCase, baseParam());

    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  it("returns a sanitized failure result when askAgent throws", async () => {
    const { logError } = require("../../../../../utils/logger");
    mockAskAgent.mockRejectedValue(new Error("OpenCode timeout secret-token"));

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].executed).toBe(true);
    expect(
      results[0].errors?.some((e) =>
        String(e).includes("DetectPotentialProblemsUseCase"),
      ),
    ).toBe(true);
    expect(
      results[0].errors?.some((e) =>
        String(e).includes("Unable to detect potential problems."),
      ),
    ).toBe(true);
    expect(JSON.stringify(results)).not.toContain("secret-token");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("secret-token");
  });

  it("reports a sanitized failure when provider review-comment publication fails", async () => {
    const providerError = new Error("provider rejected secret-token");
    const createReview = jest.fn().mockRejectedValue(providerError);
    const commandRepository = new PullRequestReviewCommentCommandRepository(
      {
        getClient: jest.fn(() => ({
          rest: { pulls: { createReview } },
        })),
      } as never,
      { getClient: jest.fn() } as never,
    );
    const rulesPort = { loadRules: jest.fn().mockResolvedValue([]) };
    const listReviewThreadStates = jest.fn().mockResolvedValue({});
    const issueComments = {
      addComment: (issueNumber: number, body: string, options?: { commitSha?: string }) =>
        mockAddComment('owner', 'repo', issueNumber, body, 'secret-token', options),
      updateComment: (
        issueNumber: number,
        commentId: number,
        body: string,
        options?: { commitSha?: string },
      ) => mockUpdateComment(
        'owner',
        'repo',
        issueNumber,
        commentId,
        body,
        'secret-token',
        options,
      ),
    };
    const pullRequestComments = {
      createReviewWithComments: (
        pullRequestNumber: number,
        commitId: string,
        body: string,
        comments: Parameters<PullRequestReviewCommentCommandRepository['createReviewWithComments']>[5],
      ) => commandRepository.createReviewWithComments(
        'owner',
        'repo',
        pullRequestNumber,
        commitId,
        body,
        comments,
        'secret-token',
      ),
      updatePullRequestReviewComment: jest.fn().mockResolvedValue(undefined),
      resolvePullRequestReviewThread: jest.fn().mockResolvedValue(undefined),
      unresolvePullRequestReviewThread: jest.fn().mockResolvedValue(undefined),
      listPullRequestReviewComments: (pullRequestNumber: number) =>
        mockListPullRequestReviewComments('owner', 'repo', pullRequestNumber, 'secret-token'),
      listPullRequestReviews: (pullRequestNumber: number) =>
        mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'secret-token'),
      updatePullRequestReview: (pullRequestNumber: number, reviewIdentity: string, body: string) =>
        mockUpdatePullRequestReview('owner', 'repo', pullRequestNumber, reviewIdentity, body, 'secret-token'),
    };
    const context = {
      getPullRequest: async (pullRequestNumber: number) => ({
        number: pullRequestNumber,
        state: 'open' as const,
        draft: false,
        baseRepository: { owner: 'owner', name: 'repo' },
        headRepositoryOwner: 'owner',
        headRef: 'feature/head',
        headSha: await mockGetPullRequestHeadSha(pullRequestNumber),
      }),
      findOpenPullRequestsByExactHead: async (headOwner: string, headRef: string) => {
        const numbers = await mockFindExactHeadCandidateNumbers(headRef);
        return Promise.all(numbers.map(async (number: number) => ({
          number,
          state: 'open' as const,
          draft: false,
          baseRepository: { owner: 'owner', name: 'repo' },
          headRepositoryOwner: headOwner,
          headRef,
          headSha: await mockGetPullRequestHeadSha(number),
        })));
      },
      listIssueComments: async (issueNumber: number) => {
        const value = await mockListIssueComments('owner', 'repo', issueNumber, 'secret-token');
        return { value, coverage: completeCoverage('issue-comments', value.length) };
      },
      listPullRequestReviewComments: async (pullRequestNumber: number) => {
        const value = await mockListPullRequestReviewComments(
          'owner',
          'repo',
          pullRequestNumber,
          'secret-token',
        );
        return {
          value,
          coverage: completeCoverage('pull-request-comments', value.length),
        };
      },
      listPullRequestReviews: async (pullRequestNumber: number) => {
        const value = await mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'secret-token');
        return { value, coverage: completeCoverage('pull-request-reviews', value.length) };
      },
      listPullRequestReviewThreadStates: async (pullRequestNumber: number) => {
        const value = await listReviewThreadStates(pullRequestNumber);
        return {
          value,
          coverage: completeCoverage('review-threads', Object.keys(value).length),
        };
      },
      getReviewDiffSnapshot: async (pullRequestNumber: number) => {
        const value = await mockGetReviewDiffSnapshot(
          'owner',
          'repo',
          pullRequestNumber,
          'secret-token',
        );
        return { value, coverage: completeCoverage('diff', value.changes.length) };
      },
      getPullRequestHeadSha: (pullRequestNumber: number) =>
        mockGetPullRequestHeadSha('owner', 'repo', pullRequestNumber, 'secret-token'),
      getPullRequestReviewCommentBody: jest.fn().mockResolvedValue(null),
      loadRules: rulesPort.loadRules,
    };
    const integratedUseCase = new DetectPotentialProblemsUseCase(
      {
        query: (request: {
          configuration: unknown;
          agentId: string;
          prompt: string;
          options?: unknown;
        }) =>
          Promise.resolve(mockAskAgent(
            request.configuration,
            request.agentId,
            request.prompt,
            request.options,
          )).then((response) => response && typeof response === 'object' && !Array.isArray(response)
            ? {
                outputLocale: 'en-US',
                ...partitionAttestation(request.prompt, response as Record<string, unknown>),
                ...response,
              }
            : response),
      },
      {
        context,
        publication: { issueComments, pullRequestComments },
        resolution: { issueComments, pullRequestComments },
        reconciliation: {
          snapshot: {
            listIssueComments: (issueNumber: number) =>
              mockListIssueComments('owner', 'repo', issueNumber, 'secret-token'),
            listPullRequestReviewComments: pullRequestComments.listPullRequestReviewComments,
            listPullRequestReviewThreadStates: listReviewThreadStates,
            listPullRequestReviews: (pullRequestNumber: number) =>
              mockListPullRequestReviews('owner', 'repo', pullRequestNumber, 'secret-token'),
            getPullRequestHeadSha: context.getPullRequestHeadSha,
            navigationForPullRequest: () => ({
              pullRequestUrl: 'https://github.com/org/repo/pull/7',
              commitUrl: `https://github.com/org/repo/commit/${'a'.repeat(40)}`,
            }),
          },
          presentation: {
            comments: issueComments,
            updatePullRequestReview: jest.fn().mockResolvedValue(undefined),
          },
        },
      },
    );
    mockAskAgent.mockResolvedValue({
      outputLocale: 'en-US',
      findings: [
        {
          id: "f1",
          title: "Finding",
          description: "Description",
          file: "src/a.ts",
          line: 1,
        },
      ],
    });
    mockFindExactHeadCandidateNumbers.mockResolvedValue([50]);
    mockGetPullRequestHeadSha.mockResolvedValue('d'.repeat(40));
    mockGetChangedFiles.mockResolvedValue([
      { filename: "src/a.ts", status: "modified" },
    ]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([
      { path: "src/a.ts", firstLine: 1 },
    ]);
    mockListPullRequestReviewComments.mockResolvedValue([]);

    const results = await integratedUseCase.invoke(
      projectBugbotReviewOperationContext(baseParam({
        tokens: { token: "secret-token" },
      })),
    );

    expect(createReview).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    const errors = results[0].errors.map((error) => error.message).join("\n");
    expect(results[0].errors.map((error) => error.code)).toEqual([
      "provider.unavailable", "validation.evidence-unavailable",
    ]);
    expect(errors).toContain("Finding mutation failed: stage=publication");
    expect(errors).not.toContain("provider rejected");
    expect(errors).not.toContain("secret-token");
  });

  it("step message includes both findings count and resolved count when both present", async () => {
    mockAskAgent.mockResolvedValue({
      findings: [{ id: "new-1", title: "New", description: "D" }],
      resolved_findings: [{ id: "old-1", resolution: "fixed" }],
    });
    mockListIssueComments.mockResolvedValue([
      {
        id: 1,
        body: markerFor({ id: "old-1", title: "Old", description: "Description." }),
        user: { login: "bot" },
      },
    ]);

    const results = await invokeUseCase(useCase, baseParam());

    expect(results[0].success).toBe(true);
    expect(results[0].steps?.[0]).toMatch(
      /1 new\/current finding.*1 marked as resolved/,
    );
  });

  it("when there are no open PRs, does not call createReviewWithComments or getPullRequestHeadSha", async () => {
    mockFindExactHeadCandidateNumbers.mockResolvedValue([]);
    mockAskAgent.mockResolvedValue({
      findings: [{ id: "f1", title: "T", description: "D" }],
    });

    await invokeUseCase(useCase, baseParam());

    expect(mockGetPullRequestHeadSha).not.toHaveBeenCalled();
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    expect(mockAddComment).toHaveBeenCalledTimes(1);
  });

  it("when finding has no file/line, keeps it inside the PR review", async () => {
    mockAskAgent.mockResolvedValue({
      findings: [
        { id: "no-loc", title: "General issue", description: "No location." },
      ],
    });
    mockFindExactHeadCandidateNumbers.mockResolvedValue([200]);
    mockGetPullRequestHeadSha.mockResolvedValue('e'.repeat(40));
    mockGetChangedFiles.mockResolvedValue([
      { filename: "lib/helper.ts", status: "modified" },
    ]);
    mockGetFilesWithFirstDiffLine.mockResolvedValue([
      { path: "lib/helper.ts", firstLine: 1 },
    ]);
    mockGetFilesWithDiffLocations.mockResolvedValue([
      { path: "lib/helper.ts", locations: [{ line: 1, side: "RIGHT" }] },
    ]);
    mockListPullRequestReviewComments.mockResolvedValue([]);

    await invokeUseCase(useCase, baseParam());

    expect(mockAddComment).toHaveBeenCalledWith(
      'owner',
      'repo',
      200,
      expect.stringContaining('Bugbot: review needs verification'),
      'token',
      { commitSha: 'e'.repeat(40) },
    );
    expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
      "owner",
      "repo",
      200,
      'e'.repeat(40),
      expect.stringContaining("General issue"),
      [],
      "token",
    );
  });

  it("when existing finding has prCommentId for same PR, updates review comment instead of creating", async () => {
    const finding = {
      id: "same-pr-finding",
      title: "Same",
      description: "Desc",
      file: "x.ts",
      line: 1,
    };
    mockListIssueComments.mockResolvedValue([]);
    mockFindExactHeadCandidateNumbers.mockResolvedValue([60]);
    mockListPullRequestReviewComments.mockResolvedValue([
      {
        id: 555,
        identity: "PRRC_555",
        authorLogin: "bot",
        body: `## Same\n\n${markerFor(finding)}`,
        path: "x.ts",
        line: 1,
      },
    ]);
    mockGetPullRequestHeadSha.mockResolvedValue('f'.repeat(40));
    mockGetChangedFiles.mockResolvedValue([
      { filename: "x.ts", status: "modified" },
    ]);
    mockAskAgent.mockResolvedValue({ findings: [finding] });

    await invokeUseCase(useCase, baseParam());

    expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledWith(
      "owner",
      "repo",
      "PRRC_555",
      expect.stringContaining("Same"),
      "token",
    );
    expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
  });

  it("uses branches.development when currentConfiguration.parentBranch is undefined", async () => {
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });
    const param = baseParam({
      currentConfiguration: { parentBranch: undefined },
      branches: { development: "main" },
    });

    await invokeUseCase(useCase, param);

    const prompt = mockAskAgent.mock.calls[0][2];
    expect(prompt).toContain("Base branch: main");
  });

  it("extracts title from comment body (## line) for previous findings in prompt", async () => {
    mockListIssueComments.mockResolvedValue([
      {
        id: 111,
        body: `## Extracted Title Here\n\nSome body.\n\n${markerFor({ id: "ex-id", title: "Extracted Title Here", description: "Some body." })}`,
        user: { login: "bot" },
      },
    ]);
    mockAskAgent.mockResolvedValue({ findings: [], resolved_findings: [] });

    await invokeUseCase(useCase, baseParam());

    const prompt = mockAskAgent.mock.calls[0][2];
    expect(prompt).toContain("Extracted Title Here");
    expect(prompt).toContain("ex-id");
  });

  it("fails closed when findings is not an array", async () => {
    mockAskAgent.mockResolvedValue({ findings: "not-array" });

    const results = await invokeUseCase(useCase, baseParam());

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(results[0].errors?.[0].message).toContain("no potential-problem analysis");
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it("does not update comment to resolved when already resolved in marker", async () => {
    mockListIssueComments.mockResolvedValue([
      {
        id: 222,
        body: `## Already resolved\n\n${markerFor({ id: "done-id", title: "Already resolved", description: "Description." }, true)}`,
        user: { login: "bot" },
      },
    ]);
    mockAskAgent.mockResolvedValue({
      findings: [],
      resolved_findings: [{ id: "done-id", resolution: "fixed" }],
    });

    await invokeUseCase(useCase, baseParam());

    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  describe("marker replacement (regex-based, tolerates format variations)", () => {
    it("replaces marker in issue comment when marker has extra whitespace", async () => {
      mockListIssueComments.mockResolvedValue([
        {
          id: 333,
          body: `## Whitespace variant\n\n<!--  copilot-bugbot   finding_id: "spacey-id"   resolved:false   finding_fingerprint: "fp-11111111"   finding_semantic: "sf-11111111"   -->`,
          user: { login: "bot" },
        },
      ]);
      mockAskAgent.mockResolvedValue({
        findings: [],
        resolved_findings: [{ id: "spacey-id", resolution: "fixed" }],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockUpdateComment).toHaveBeenCalledTimes(1);
      expect(mockUpdateComment).toHaveBeenCalledWith(
        "owner",
        "repo",
        42,
        333,
        expect.any(String),
        "token",
        undefined,
      );
      const updatedBody = mockUpdateComment.mock.calls[0][4];
      expect(updatedBody).toContain("resolved:true");
      expect(updatedBody).toContain(
          "**Resolved:** The configured agent confirmed it was fixed in the latest analysis.",
      );
      expect(updatedBody).toContain("copilot-bugbot");
    });

    it("replaces marker in PR review comment when marker has extra whitespace", async () => {
      mockListIssueComments.mockResolvedValue([]);
      mockFindExactHeadCandidateNumbers.mockResolvedValue([80]);
      mockGetChangedFiles.mockResolvedValue([
        { filename: "src/b.ts", status: "modified" },
      ]);
      mockListPullRequestReviewComments
        .mockResolvedValueOnce([
          {
            id: 444,
            identity: "PRRC_444",
            authorLogin: "bot",
            body: `## PR spacey\n\n<!--  copilot-bugbot   finding_id: "pr-spacey-id"   resolved:false   finding_fingerprint: "fp-11111111"   finding_semantic: "sf-11111111"   -->`,
            path: "src/b.ts",
            line: 1,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 444,
            identity: "PRRC_444",
            authorLogin: "bot",
            body: `## PR spacey\n\n<!--  copilot-bugbot   finding_id: "pr-spacey-id"   resolved:false   finding_fingerprint: "fp-11111111"   finding_semantic: "sf-11111111"   -->`,
            path: "src/b.ts",
            line: 1,
          },
        ]);
      mockAskAgent.mockResolvedValue({
        findings: [],
        resolved_findings: [{ id: "pr-spacey-id", resolution: "fixed" }],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledTimes(1);
      const updatedBody = mockUpdatePullRequestReviewComment.mock.calls[0][3];
      expect(updatedBody).toContain("resolved:true");
    });

    it("replaces marker when finding id contains regex-special characters", async () => {
      const findingId = "src/utils (helper).ts:10:possible-null";
      mockListIssueComments.mockResolvedValue([
        {
          id: 555,
          body: `## Regex id\n\n${markerFor({ id: findingId, title: "Regex id", description: "Description." })}`,
          user: { login: "bot" },
        },
      ]);
      mockAskAgent.mockResolvedValue({
        findings: [],
        resolved_findings: [{ id: findingId, resolution: "fixed" }],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockUpdateComment).toHaveBeenCalledTimes(1);
      const updatedBody = mockUpdateComment.mock.calls[0][4];
      expect(updatedBody).toContain("resolved:true");
      expect(updatedBody).toContain(findingId);
    });

    it("rejects finding ids that cannot be represented losslessly in markers", async () => {
      const findingWithBadChars = "file.ts:1:bad-->id<!with<newline>\nhere";
      mockAskAgent.mockResolvedValue({
        findings: [
          {
            id: findingWithBadChars,
            title: "Sanitized ID",
            description: "Finding with unsafe ID chars.",
          },
        ],
      });

      const results = await invokeUseCase(useCase, baseParam());

      expect(mockAddComment).not.toHaveBeenCalled();
      expect(results[0].success).toBe(true);
    });
  });

  describe("bugbot pipeline: severity, ignore paths, limit", () => {
    it("filters out findings below bugbot-severity (minSeverity)", async () => {
      const param = baseParam({
        ai: new Ai(
          "http://localhost:4096",
          "opencode/model",
          false,
          [],
          false,
          "medium",
          20,
        ),
      });
      mockAskAgent.mockResolvedValue({
        findings: [
          {
            id: "low-1",
            title: "Low severity",
            description: "D",
            severity: "low",
          },
          {
            id: "high-1",
            title: "High severity",
            description: "D",
            severity: "high",
          },
        ],
        resolved_findings: [],
      });

      await invokeUseCase(useCase, param);

      expect(mockAddComment).toHaveBeenCalledTimes(1);
      expect(mockAddComment.mock.calls[0][3]).toContain("High severity");
      expect(mockAddComment.mock.calls[0][3]).not.toContain("Low severity");
    });

    it("filters out findings with unsafe file path (path traversal, null byte, absolute)", async () => {
      mockAskAgent.mockResolvedValue({
        findings: [
          { id: "safe", title: "Safe", description: "D", file: "src/foo.ts" },
          {
            id: "traversal",
            title: "Bad",
            description: "D",
            file: "../../../etc/passwd",
          },
          {
            id: "absolute",
            title: "Absolute",
            description: "D",
            file: "/etc/passwd",
          },
        ],
        resolved_findings: [],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockAddComment).toHaveBeenCalledTimes(1);
      expect(mockAddComment.mock.calls[0][3]).toContain("Safe");
      expect(mockAddComment.mock.calls[0][3]).not.toContain("Bad");
      expect(mockAddComment.mock.calls[0][3]).not.toContain("Absolute");
    });

    it("filters out findings in ai-ignore-files paths", async () => {
      const param = baseParam({
        ai: new Ai(
          "http://localhost:4096",
          "opencode/model",
          false,
          ["src/ignored/*", "**/build/**"],
          false,
          "low",
          20,
        ),
      });
      mockAskAgent.mockResolvedValue({
        findings: [
          {
            id: "ignored-1",
            title: "In ignored dir",
            description: "D",
            file: "src/ignored/foo.ts",
          },
          {
            id: "ok-1",
            title: "Not ignored",
            description: "D",
            file: "src/app/bar.ts",
          },
        ],
        resolved_findings: [],
      });

      await invokeUseCase(useCase, param);

      expect(mockAddComment).toHaveBeenCalledTimes(1);
      expect(mockAddComment.mock.calls[0][3]).toContain("Not ignored");
      expect(mockAddComment.mock.calls[0][3]).not.toContain("In ignored dir");
    });

    it("when findings exceed limit, publishes max then one overflow summary comment on issue", async () => {
      const manyFindings = Array.from({ length: 22 }, (_, i) => ({
        id: `f${i}`,
        title: `Finding ${i}`,
        description: "Desc",
      }));
      mockAskAgent.mockResolvedValue({
        findings: manyFindings,
        resolved_findings: [],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockAddComment).toHaveBeenCalled();
      const bodies = mockAddComment.mock.calls.map((c) => c[3] as string);
      const overflowComment = bodies.find(
        (b) =>
          b.includes("More findings (comment limit)"),
      );
      expect(overflowComment).toBeDefined();
      expect(overflowComment).toContain("more findings");
      const findingComments = bodies.filter(
        (b) => b.includes("copilot-bugbot") && b.includes("finding_id"),
      );
      expect(findingComments.length).toBe(20);
    });

    it("preserves distinct findings reported on the same line", async () => {
      mockAskAgent.mockResolvedValue({
        findings: [
          {
            id: "first",
            title: "First",
            description: "D",
            file: "src/same.ts",
            line: 5,
          },
          {
            id: "second",
            title: "Second",
            description: "D",
            file: "src/same.ts",
            line: 5,
          },
        ],
        resolved_findings: [],
      });

      await invokeUseCase(useCase, baseParam());

      expect(mockAddComment).toHaveBeenCalledTimes(2);
      const bodies = mockAddComment.mock.calls.map((call) => call[3] as string);
      expect(bodies.some((body) => body.includes("First"))).toBe(true);
      expect(bodies.some((body) => body.includes("Second"))).toBe(true);
    });
  });
});

function partitionAttestation(
  prompt: string,
  response: Record<string, unknown>,
): Record<string, unknown> {
  const partitionId = prompt.match(/Return partition_id exactly as `([^`]+)`/u)?.[1];
  const headSha = prompt.match(/Return reviewed_head_sha exactly as `([^`]+)`/u)?.[1];
  return partitionId && headSha
      ? {
        ...(response.partition_id === undefined ? { partition_id: partitionId } : {}),
        ...(response.reviewed_head_sha === undefined ? { reviewed_head_sha: headSha } : {}),
        ...(response.resolved_findings === undefined ? { resolved_findings: [] } : {}),
      }
    : {};
}
