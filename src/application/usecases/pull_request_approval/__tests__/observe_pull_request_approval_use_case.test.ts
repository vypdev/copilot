import { approvalEvidenceError } from '../../../errors/approval_evidence_error';
import { ObservePullRequestApprovalUseCase } from '../observe_pull_request_approval_use_case';
import type { ApprovalEvidence } from '../../../../domain/pull_request_approval';
import type { PullRequestApprovalPort } from '../../../ports/pull_request_approval_ports';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const policy = JSON.stringify({
  version: 1, mode: 'guarded', targetRoles: ['development'], branchKinds: ['feature'],
  requireLinkedIssue: true, additionalExcludedPaths: [],
  producerAttested: true,
  testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
  coverage: { mode: 'check', checkName: 'CI Check' },
  allowHumanDismissed: false, skipWhenHumanApproved: true,
});
const target = { owner: 'owner', repository: 'repo', repositoryId: 1, pullNumber: 42 };

function evidence(): ApprovalEvidence {
  return {
    repositoryId: 1, pullNumber: 42, headSha: head, baseSha: base, testedMergeSha: 'c'.repeat(40),
    mergeCommitVerified: true, baseRef: 'develop',
    targetRole: 'development', branchKind: 'feature', linkedIssue: true,
    open: true, draft: false, sameRepository: true, authorId: 10, authorIsBot: false, botUserId: 20,
    changedPaths: ['src/feature.ts'], filesComplete: true,
    rulesReadable: true, dismissesStaleReviews: true, humanReviewRequired: true, requiredChecks: ['CI Check'],
    reviewCheckPinnedToActions: true,
    guardedWorkflowRequired: true, guardedWorkflowPinnedToTrustedSource: true,
    checks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check', headSha: head,
      conclusion: 'success', status: 'completed', runId: 50, attempt: 1 }],
    reviewCheck: { id: 90, sourceAppSlug: 'github-actions', externalId: `bugbot:42:${base}:${head}:default:14:1`, headSha: head,
      conclusion: 'success', status: 'completed', producerRunVerified: true, executableVerified: true },
    bugbot: { headSha: head, outcome: 'complete', coverage: 'complete', open: 0,
      reopened: 0, dismissed: 0, verificationRequired: 0, unknown: 0 },
    bugbotSeverity: 'info', bugbotDryRun: false, reviews: [], reviewHistoryComplete: true,
  };
}

function port(overrides: Partial<PullRequestApprovalPort> = {}): PullRequestApprovalPort {
  return {
    readPolicy: jest.fn().mockResolvedValue(policy),
    loadEvidence: jest.fn().mockResolvedValue(evidence()),
    submitApproval: jest.fn().mockResolvedValue({ id: 7, commitId: head, userId: 20, state: 'APPROVED' }),
    requestChanges: jest.fn().mockResolvedValue({ id: 8, commitId: head, userId: 20, state: 'CHANGES_REQUESTED' }),
    publishAssessment: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const approved = { id: 7, userId: 20, state: 'APPROVED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' };
const changesRequested = { id: 8, userId: 20, state: 'CHANGES_REQUESTED', commitId: head, submittedAt: '2026-01-01T00:00:01Z' };

describe('ObservePullRequestApprovalUseCase', () => {
  it('does nothing when the runtime policy is absent', async () => {
    const gateway = port({ readPolicy: jest.fn().mockResolvedValue(undefined) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.status).toBe('off');
    expect(gateway.loadEvidence).not.toHaveBeenCalled();
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('blocks an invalid policy without PR mutation', async () => {
    const gateway = port({ readPolicy: jest.fn().mockResolvedValue('{') });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('invalid-policy');
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it.each([
    ['denied Variable access', { status: 403, message: 'private provider diagnostic' }],
    ['unavailable GitHub transport', new Error('private transport diagnostic')],
  ])('distinguishes %s from malformed policy without any PR mutation', async (_label, error) => {
    const gateway = port({ readPolicy: jest.fn().mockRejectedValue(error) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'blocked', code: 'policy-unavailable' }, publication: 'not-applicable' });
    expect(result.decision.detail).toContain('runtime PAT');
    expect(result.decision.detail).toContain('Actions Variables');
    expect(JSON.stringify(result)).not.toContain('private');
    expect(gateway.loadEvidence).not.toHaveBeenCalled();
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('posts once only after readback confirms the exact native review', async () => {
    const loadEvidence = jest.fn().mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), reviews: [approved] });
    const gateway = port({ loadEvidence });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('approved');
    expect(result.reviewId).toBe(7);
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.submitApproval).toHaveBeenCalledWith(target, head, expect.stringContaining('copilot:guarded-approval:v1'));
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.objectContaining({ headSha: head }), expect.objectContaining({ code: 'approved' }), 7);
  });
  it('does not post an approval when the target branch does not require the trusted gate', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), guardedWorkflowRequired: false }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'guarded-workflow-not-required' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.anything(),
      expect.objectContaining({ code: 'guarded-workflow-not-required' }), undefined);
  });
  it.each([
    [{ targetRole: undefined }, 'target-role'],
    [{ branchKind: undefined }, 'branch-kind'],
    [{ linkedIssue: false }, 'linked-issue'],
  ] as const)('publishes the distinct %s scope reason without submitting an approval', async (change, code) => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), ...change }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'recommend', code });
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.anything(),
      expect.objectContaining({ code }), undefined);
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('cancels the approval POST if the trusted workflow requirement disappears during the pre-submit reread', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), guardedWorkflowRequired: false }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'guarded-workflow-not-required' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('1140 review C67: cancels the approval POST if the human-review rule disappears during the pre-submit reread', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), humanReviewRequired: false }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'human-approval-rule-missing' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('withholds the assessment when a pre-submit reread finds an approval after the trusted gate disappears', async () => {
    const current = evidence();
    const unprotected = { ...current, guardedWorkflowRequired: false, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(unprotected) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-superseded' },
      publication: 'not-applicable' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('cancels the approval POST if the required workflow source becomes unpinned', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), guardedWorkflowPinnedToTrustedSource: false }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'guarded-workflow-not-required' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('compensates a same-head approval first seen during the pre-submit reread', async () => {
    const initial = evidence();
    const failed = { ...initial, reviewCheck: { ...initial.reviewCheck!, id: 91, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(failed).mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ ...failed, reviews: [approved, changesRequested] }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'approval-compensated' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.requestChanges).toHaveBeenCalledTimes(1);
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.anything(),
      expect.objectContaining({ code: 'approval-compensated' }), 8);
  });
  it('does not treat a prior approval or card as authoritative after a later failed Review', async () => {
    const current = evidence();
    const failed = { ...current,
      reviewCheck: { ...current.reviewCheck!, id: 91, conclusion: 'failure' },
      reviews: [approved],
    };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ ...failed, reviews: [approved, changesRequested] }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'approval-compensated' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.requestChanges).toHaveBeenCalledWith(target, head, expect.stringContaining('copilot:guarded-compensation:v1'));
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.anything(),
      expect.objectContaining({ code: 'approval-compensated' }), 8);
  });
  it('keeps a pending Review pending even when an earlier bot approval exists', async () => {
    const pending = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, status: 'in_progress', conclusion: null },
      reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue(pending) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'pending', code: 'review-check-pending' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, pending,
      expect.objectContaining({ code: 'review-check-pending' }), undefined);
  });
  it.each([
    ['trusted gate is not required', { guardedWorkflowRequired: false }, 'guarded-workflow-not-required'],
    ['human-review rule is absent', { humanReviewRequired: false }, 'human-approval-rule-missing'],
    ['branch rules are unreadable', { rulesReadable: false }, 'unsafe-rules'],
    ['stale review dismissal is off', { dismissesStaleReviews: false }, 'unsafe-rules'],
  ])('does not request changes for an earlier approval when %s', async (_label, change, code) => {
    const current = { ...evidence(), ...change, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue(current) });

    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);

    expect(result.decision).toMatchObject({ status: 'blocked', code });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, current,
      expect.objectContaining({ code }), undefined);
  });
  it('does not compensate a posted approval while its new Review is pending', async () => {
    const current = evidence();
    const pending = { ...current, reviewCheck: { ...current.reviewCheck!, id: 91, status: 'in_progress', conclusion: null },
      reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(current)
      .mockResolvedValueOnce(pending) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'pending', code: 'review-check-pending' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
  });
  it.each([
    ['repository', { repositoryId: 2 }],
    ['pull request', { pullNumber: 43 }],
    ['head', { headSha: 'd'.repeat(40) }],
    ['base', { baseSha: 'd'.repeat(40) }],
    ['guarded workflow requirement', { guardedWorkflowRequired: false }],
    ['human-review requirement', { humanReviewRequired: false }],
    ['guarded workflow source', { guardedWorkflowPinnedToTrustedSource: false }],
  ])('does not post a compensating review after the %s changes', async (_label, change) => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed).mockResolvedValueOnce({ ...failed, ...change }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-superseded' }, publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('does not request changes when fresh evidence can no longer be read', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed)
      .mockRejectedValueOnce(approvalEvidenceError('pull-request', 'http-503')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-evidence-unavailable' },
      failure: { retryable: true }, publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('does not request changes when fresh native review history is incomplete', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ ...failed, reviewHistoryComplete: false }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-evidence-unavailable' },
      failure: { retryable: false, recovery: { variables: { operation: 'reviews', reason: 'page-limit' } } },
      publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
  });
  it('does not request changes if the fresh Review already allows the earlier approval', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const recovered = { ...failed, reviewCheck: evidence().reviewCheck };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed).mockResolvedValueOnce(recovered) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-superseded' }, publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
  });
  it.each(['recommend', 'off'] as const)('does not request changes after policy switches to %s', async mode => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' },
      reviews: [approved] };
    const gateway = port({ readPolicy: jest.fn().mockResolvedValueOnce(policy)
      .mockResolvedValueOnce(JSON.stringify({ ...JSON.parse(policy), mode })),
    loadEvidence: jest.fn().mockResolvedValue(failed) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-policy-changed' },
      publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it.each(['off', 'unavailable'] as const)('does not compensate when policy becomes %s during evidence reread', async state => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' },
      reviews: [approved] };
    const readPolicy = jest.fn().mockResolvedValueOnce(policy).mockResolvedValueOnce(policy);
    if (state === 'off') readPolicy.mockResolvedValueOnce(JSON.stringify({ ...JSON.parse(policy), mode: 'off' }));
    else readPolicy.mockRejectedValueOnce(new Error('private provider response'));
    const gateway = port({ readPolicy, loadEvidence: jest.fn().mockResolvedValue(failed) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending',
      code: state === 'off' ? 'compensation-policy-changed' : 'compensation-policy-unavailable' },
      publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private provider response');
  });
  it('does not request changes when current policy cannot be reread', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' },
      reviews: [approved] };
    const gateway = port({ readPolicy: jest.fn().mockResolvedValueOnce(policy)
      .mockRejectedValueOnce(new Error('private provider response')),
    loadEvidence: jest.fn().mockResolvedValue(failed) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-policy-unavailable' },
      publication: 'not-applicable' });
    expect(JSON.stringify(result)).not.toContain('private provider response');
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('reevaluates the latest Review after GitHub accepts the approval POST', async () => {
    const current = evidence();
    const failed = { ...current, reviewCheck: { ...current.reviewCheck!, id: 91, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current)
      .mockResolvedValueOnce(current).mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ ...failed, reviews: [approved, changesRequested] }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'approval-compensated' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).toHaveBeenCalledTimes(1);
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target,
      expect.objectContaining({ reviewCheck: expect.objectContaining({ id: 91, conclusion: 'failure' }) }),
      expect.objectContaining({ code: 'approval-compensated' }), 8);
    expect(result.evidence?.reviewCheck?.id).toBe(91);
  });
  it('does not compensate a posted approval if policy switches off before post-submit reread', async () => {
    const current = evidence();
    const failed = { ...current, reviewCheck: { ...current.reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ readPolicy: jest.fn().mockResolvedValueOnce(policy).mockResolvedValueOnce(policy)
      .mockResolvedValueOnce(JSON.stringify({ ...JSON.parse(policy), mode: 'off' })),
    loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(current).mockResolvedValueOnce(failed) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-policy-changed' },
      publication: 'not-applicable' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('does not settle a blocked result when the compensating review POST is unconfirmed', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue(failed),
      requestChanges: jest.fn().mockRejectedValue(new Error('timeout')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'pending', code: 'compensation-unknown' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.requestChanges).toHaveBeenCalledTimes(1);
  });
  it('confirms an accepted compensating review after an ambiguous transport failure', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ ...failed, reviews: [approved, changesRequested] }),
    requestChanges: jest.fn().mockRejectedValue(new Error('timeout')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'approval-compensated' });
    expect(gateway.requestChanges).toHaveBeenCalledTimes(1);
  });
  it('keeps compensation unsettled when native review readback fails', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' }, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockRejectedValueOnce(approvalEvidenceError('reviews', 'http-503')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-unknown' },
      failure: { retryable: true } });
    expect(gateway.requestChanges).toHaveBeenCalledTimes(1);
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it.each([
    ['guarded workflow', { guardedWorkflowRequired: false }],
    ['human-review', { humanReviewRequired: false }],
  ])('reports the removed %s rule after an accepted approval without posting a change request', async (_label, change) => {
    const current = evidence();
    const unprotected = { ...current, ...change, reviews: [approved] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(current)
      .mockResolvedValueOnce(unprotected)
      .mockResolvedValueOnce(unprotected) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-superseded' },
      publication: 'not-applicable' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('never repeats a confirmed compensating review on the same head', async () => {
    const failed = { ...evidence(), reviewCheck: { ...evidence().reviewCheck!, conclusion: 'failure' },
      reviews: [approved, changesRequested] };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue(failed) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'blocked', code: 'review-check-failed' });
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('supersedes a revision or policy change before the review POST', async () => {
    const gateway = port({
      loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce({ ...evidence(), baseSha: 'c'.repeat(40) }),
    });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('superseded');
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('names a Review failure discovered at the pre-submit reread without posting', async () => {
    const current = evidence();
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce({ ...current,
      reviewCheck: { ...current.reviewCheck!, id: 91, conclusion: 'failure' },
    }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('review-check-failed');
    expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target,
      expect.objectContaining({ reviewCheck: expect.objectContaining({ id: 91, conclusion: 'failure' }) }),
      expect.objectContaining({ code: 'review-check-failed' }), undefined);
    expect(result.evidence?.reviewCheck?.id).toBe(91);
  });
  it('supersedes changed but still eligible Review evidence before posting', async () => {
    const current = evidence();
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce({ ...current,
      reviewCheck: { ...current.reviewCheck!, id: 91 },
    }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'pending', code: 'superseded' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('reports a failed pre-submit reread without posting an approval', async () => {
    const gateway = port({
      loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockRejectedValueOnce(new Error('forbidden')),
    });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('pre-submit-unavailable');
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('does not repeat a previously approved exact head', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), reviews: [approved] }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.status).toBe('already-approved');
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('recovers an ambiguous POST timeout by reading the accepted review', async () => {
    const gateway = port({
      loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
        .mockResolvedValueOnce({ ...evidence(), reviews: [approved] }),
      submitApproval: jest.fn().mockRejectedValue(new Error('timeout')),
    });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('approved');
    expect(result.reviewId).toBe(7);
  });
  it('does not report approval when the native review was dismissed before readback', async () => {
    const gateway = port({
      loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
        .mockResolvedValueOnce({ ...evidence(), reviews: [{ ...approved, state: 'DISMISSED' }] }),
    });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('publication-unknown');
  });
  it('preserves a confirmed dismissal after an earlier same-head approval', async () => {
    const dismissed = { ...approved, id: 8, state: 'DISMISSED', submittedAt: '2026-01-01T00:00:01Z' };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), reviews: [approved, dismissed] }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision).toMatchObject({ status: 'recommend', code: 'approval-dismissed' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).toHaveBeenCalledWith(target, expect.anything(),
      expect.objectContaining({ code: 'approval-dismissed' }), undefined);
  });
  it('preserves a confirmed native review when card publication fails', async () => {
    const gateway = port({
      loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
        .mockResolvedValueOnce({ ...evidence(), reviews: [approved] }),
      publishAssessment: jest.fn().mockRejectedValue(new Error('card failure')),
    });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ reviewId: 7, publication: 'failed', decision: { code: 'approved' } });
  });
  it('retains the evidence failure when publishing its blocked assessment also fails', async () => {
    const diagnostics = [{ operation: 'rules', reason: 'http-503', permission: 'metadata-read' }] as const;
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), diagnostics }),
      publishAssessment: jest.fn().mockRejectedValue(new Error('card failure')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { code: 'evidence-unavailable' }, failure: { retryable: true }, publication: 'failed' });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('rejects a mismatched bound repository before any publication', async () => {
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), repositoryId: 2 }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('target-mismatch');
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
});


describe('approval read failure propagation (#619)', () => {
  it('retains the exact semantic failure through the use case without an approval or assessment', async () => {
    const failure = approvalEvidenceError('jobs', 'http-403');
    const gateway = port({ loadEvidence: jest.fn().mockRejectedValue(failure) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.failure).toBe(failure); expect(result.decision.code).toBe('evidence-unavailable');
    expect(gateway.submitApproval).not.toHaveBeenCalled(); expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('blocks even otherwise eligible evidence when an independent rule read failed', async () => {
    const diagnostics = [{ operation: 'rules', reason: 'http-403', permission: 'metadata-read' }] as const;
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValue({ ...evidence(), diagnostics }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { code: 'evidence-unavailable' }, failure: { retryable: false } });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('blocks a new diagnostic discovered on the final evidence reread', async () => {
    const diagnostics = [{ operation: 'merge-commit', reason: 'http-503', permission: 'contents-read' }] as const;
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce({ ...evidence(), diagnostics }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { code: 'pre-submit-unavailable' }, failure: { retryable: true } });
    expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('never approves after a successful evidence reread followed by a policy read failure', async () => {
    const gateway = port({ readPolicy: jest.fn().mockResolvedValueOnce(policy).mockRejectedValueOnce(new Error('SECRET')) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.decision.code).toBe('pre-submit-unavailable'); expect(gateway.submitApproval).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
});


describe('final policy and post-submit evidence diagnostics', () => {
  it('withholds assessment when a post-submit review page is incomplete despite a visible approval', async () => {
    const incomplete = { ...evidence(), reviews: [approved], reviewHistoryComplete: false };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce(incomplete) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-evidence-unavailable' },
      failure: { retryable: false, recovery: { variables: { operation: 'reviews', reason: 'page-limit' } } },
      publication: 'not-applicable' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('preserves a permanent policy reread denial after successful final evidence collection', async () => {
    const failure = approvalEvidenceError('policy', 'http-403');
    const gateway = port({ readPolicy: jest.fn().mockResolvedValueOnce(policy).mockRejectedValueOnce(failure) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result.failure).toBe(failure); expect(result.failure?.retryable).toBe(false);
    expect(result.decision.code).toBe('pre-submit-unavailable'); expect(gateway.submitApproval).not.toHaveBeenCalled();
  });
  it('retains the post-submit read failure and accepted review identity without retrying the POST', async () => {
    const failure = approvalEvidenceError('reviews', 'http-403');
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence()).mockRejectedValueOnce(failure) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ reviewId: 7, decision: { code: 'publication-unknown' }, failure: { retryable: false } });
    expect(result.failure).toBe(failure); expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
  });
  it('does not claim verified approval when post-submit native review facts coexist with an evidence diagnostic', async () => {
    const diagnostics = [{ operation: 'rules', reason: 'http-503', permission: 'metadata-read' }] as const;
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce({ ...evidence(), reviews: [approved], diagnostics })
      .mockResolvedValueOnce({ ...evidence(), reviews: [approved, changesRequested], diagnostics }) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-evidence-unavailable' },
      failure: { retryable: true }, publication: 'not-applicable' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
  });
  it('does not publish a diagnosed post-submit rules snapshot with a confirmed same-head approval', async () => {
    const diagnostics = [{ operation: 'rules', reason: 'http-503', permission: 'metadata-read' }] as const;
    const unreadable = { ...evidence(), reviews: [approved], diagnostics,
      rulesReadable: false, dismissesStaleReviews: false, requiredChecks: [], reviewCheckPinnedToActions: false };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce(unreadable) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'compensation-evidence-unavailable' },
      failure: { retryable: true }, publication: 'not-applicable' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.requestChanges).not.toHaveBeenCalled();
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
  it('does not publish an unavailable post-submit snapshot when approval acceptance is unknown', async () => {
    const diagnostics = [{ operation: 'rules', reason: 'http-503', permission: 'metadata-read' }] as const;
    const unreadable = { ...evidence(), diagnostics, rulesReadable: false,
      dismissesStaleReviews: false, requiredChecks: [], reviewCheckPinnedToActions: false };
    const gateway = port({ loadEvidence: jest.fn().mockResolvedValueOnce(evidence()).mockResolvedValueOnce(evidence())
      .mockResolvedValueOnce(unreadable) });
    const result = await new ObservePullRequestApprovalUseCase(gateway).execute(target);
    expect(result).toMatchObject({ decision: { status: 'pending', code: 'publication-unknown' },
      failure: { retryable: true }, publication: 'not-applicable' });
    expect(gateway.submitApproval).toHaveBeenCalledTimes(1);
    expect(gateway.publishAssessment).not.toHaveBeenCalled();
  });
});
