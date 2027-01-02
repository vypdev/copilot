import { packReviewConversation } from '../../application/policies/bugbot_conversation_packing_policy';
import { decidePullRequestApproval, isApprovalReviewCheckForOtherPull, isDocumentationOnlyDiff, readApprovalReviewCheckIdentity, type ApprovalEvidence } from '../pull_request_approval';
import { DEFAULT_PULL_REQUEST_APPROVAL_POLICY, parsePullRequestApprovalPolicy, validatePullRequestApprovalPolicy, type PullRequestApprovalPolicy } from '../pull_request_approval_policy';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const testedMerge = 'c'.repeat(40);
const policy: PullRequestApprovalPolicy = {
  version: 1, mode: 'guarded', targetRoles: ['development'], branchKinds: ['feature'],
  requireLinkedIssue: true, additionalExcludedPaths: [],
  producerAttested: true,
  testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
  coverage: { mode: 'check', checkName: 'CI Check' },
  allowHumanDismissed: false, skipWhenHumanApproved: true,
};
const evidence = (): ApprovalEvidence => ({
  repositoryId: 1, pullNumber: 42, headSha: head, baseSha: base, testedMergeSha: testedMerge,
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
  bugbotSeverity: 'info', bugbotDryRun: false,
  reviews: [], reviewHistoryComplete: true,
});

describe('guarded PR approval policy', () => {
  it('excludes only a valid Actions Review identity for another PR at the same head', () => {
    const other = `bugbot:43:${base}:${head}:default:14:1`;
    expect(isApprovalReviewCheckForOtherPull(other, 'github-actions', head, 42, head)).toBe(true);
    expect(isApprovalReviewCheckForOtherPull(other, 'foreign-app', head, 42, head)).toBe(false);
    expect(isApprovalReviewCheckForOtherPull(other, 'github-actions', base, 42, head)).toBe(false);
    expect(isApprovalReviewCheckForOtherPull(`bugbot:43:${base}:${base}:default:14:1`, 'github-actions', head, 42, head)).toBe(false);
    expect(isApprovalReviewCheckForOtherPull('malformed', 'github-actions', head, 42, head)).toBe(false);
    expect(isApprovalReviewCheckForOtherPull(`bugbot:42:${base}:${head}:default:14:1`, 'github-actions', head, 42, head)).toBe(false);
  });
  it('rejects a non-string or overflowing Review Check identity before trusting its run', () => {
    expect(readApprovalReviewCheckIdentity(undefined as never)).toBeUndefined();
    expect(readApprovalReviewCheckIdentity(`bugbot:42:${base}:${head}:default:${Number.MAX_SAFE_INTEGER + 1}:1`)).toBeUndefined();
  });
  it('defaults a new setup to recommendation without a native review', () => {
    expect(DEFAULT_PULL_REQUEST_APPROVAL_POLICY.mode).toBe('recommend');
  });
  it('keeps an absent runtime Variable off', () => {
    expect(parsePullRequestApprovalPolicy(undefined).mode).toBe('off');
  });
  it('accepts one exact producer and round-trips a valid policy', () => {
    expect(validatePullRequestApprovalPolicy(policy)).toEqual([]);
    expect(parsePullRequestApprovalPolicy(JSON.stringify(policy))).toEqual(policy);
  });
  it('allows an ambiguous legacy producer list only for interactive repair, never for final policy use', () => {
    const ambiguous = { ...policy, testChecks: [...policy.testChecks,
      { name: 'CI Check', sourceAppId: 123, workflowName: 'Another CI' }] };
    expect(validatePullRequestApprovalPolicy(ambiguous, true)).toEqual([]);
    expect(validatePullRequestApprovalPolicy(ambiguous)).toContain('Trusted check names must be unique because coverage stores only a check name.');
    expect(() => parsePullRequestApprovalPolicy(JSON.stringify(ambiguous))).toThrow('unique');
  });
  it.each([
    [{ ...policy, version: 2 }, 'version'],
    [{ ...policy, targetRoles: ['development', 'development'] }, 'targetRoles'],
    [{ ...policy, branchKinds: ['release'] }, 'branchKinds'],
    [{ ...policy, additionalExcludedPaths: ['../secret'] }, 'additionalExcludedPaths'],
    [{ ...policy, testChecks: [] }, 'test checks'],
    [{ ...policy, coverage: { mode: 'check', checkName: 'Other' } }, 'checkName'],
    [{ ...policy, rogue: true }, 'Unknown'],
  ])('rejects an invalid policy field', (invalid, marker) => {
    expect(validatePullRequestApprovalPolicy(invalid).join(' ')).toContain(marker);
  });
  it('rejects malformed and oversized runtime JSON', () => {
    expect(() => parsePullRequestApprovalPolicy('{')).toThrow('valid JSON');
    expect(() => parsePullRequestApprovalPolicy(' '.repeat(16_385))).toThrow('16 KiB');
  });
  it('accepts complete current-head evidence only', () => {
    expect(decidePullRequestApproval(policy, evidence()).status).toBe('eligible');
  });
  it('rejects a Review Check that differs from the exact trusted verification artifact', () => {
    const current = evidence();
    const receipt = { runId: 14, attempt: 1, checkRunId: 90, generation: 1, policyDigest: '1'.repeat(64) };
    expect(decidePullRequestApproval(policy, { ...current, bugbot: { ...current.bugbot!, verificationReceipt: receipt } }).code)
      .toBe('review-check-source');
    expect(decidePullRequestApproval(policy, { ...current,
      reviewCheck: { ...current.reviewCheck!, externalId: `bugbot:42:${base}:${head}:${receipt.policyDigest}:14:1` },
      bugbot: { ...current.bugbot!, verificationReceipt: receipt },
    }).status).toBe('eligible');
    expect(decidePullRequestApproval(policy, { ...current,
      reviewCheck: { ...current.reviewCheck!, externalId: `bugbot:42:${base}:${head}:${'2'.repeat(64)}:14:1` },
      bugbot: { ...current.bugbot!, verificationReceipt: receipt },
    }).code).toBe('review-check-source');
  });
  it('accepts an exact native Review Check inside the trusted required workflow', () => {
    expect(decidePullRequestApproval(policy, evidence()).status).toBe('eligible');
  });
  it('rejects a separate required Review status that would block excluded fork PRs', () => {
    expect(decidePullRequestApproval(policy, { ...evidence(), requiredChecks: ['CI Check', 'Copilot / Review'] }).code)
      .toBe('review-check-conflicts-with-gate');
    expect(decidePullRequestApproval({ ...policy, mode: 'recommend' },
      { ...evidence(), requiredChecks: ['CI Check'] }).code).toBe('recommend-mode');
  });
  it('keeps exact Review producer proof without a separate required status', () => {
    expect(decidePullRequestApproval(policy, { ...evidence(), reviewCheckPinnedToActions: false }).status)
      .toBe('eligible');
    expect(decidePullRequestApproval(policy, { ...evidence(), reviewCheck: {
      ...evidence().reviewCheck!, sourceAppSlug: 'foreign-app',
    } }).code).toBe('review-check-source');
  });
  it('blocks native approval without a trusted required workflow', () => {
    expect(decidePullRequestApproval(policy, { ...evidence(), guardedWorkflowRequired: false }).code)
      .toBe('guarded-workflow-not-required');
    expect(decidePullRequestApproval(policy, { ...evidence(), guardedWorkflowPinnedToTrustedSource: false }).code)
      .toBe('guarded-workflow-not-required');
  });
  it('1140 review C67: blocks guarded approval when the current human-review rule is absent', () => {
    expect(decidePullRequestApproval(policy, { ...evidence(), humanReviewRequired: false }).code)
      .toBe('human-approval-rule-missing');
    expect(decidePullRequestApproval({ ...policy, mode: 'recommend' },
      { ...evidence(), humanReviewRequired: false }).code).toBe('recommend-mode');
  });
  it('does not count an earlier approval after the same bot requested changes on that head', () => {
    const reviews = [
      { id: 7, userId: 20, state: 'APPROVED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' },
      { id: 8, userId: 20, state: 'CHANGES_REQUESTED', commitId: head, submittedAt: '2026-01-01T00:00:01Z' },
    ];
    expect(decidePullRequestApproval(policy, { ...evidence(), reviews }).code).toBe('bot-changes-requested');
    expect(decidePullRequestApproval(policy, { ...evidence(), headSha: 'd'.repeat(40), reviews }).code)
      .not.toBe('bot-changes-requested');
  });
  it.each([
    [undefined, 'review-check-missing'],
    [{ ...evidence().reviewCheck!, status: 'in_progress', conclusion: null }, 'review-check-pending'],
    [{ ...evidence().reviewCheck!, conclusion: 'failure' }, 'review-check-failed'],
    [{ ...evidence().reviewCheck!, conclusion: 'neutral' }, 'review-check-failed'],
    [{ ...evidence().reviewCheck!, sourceAppSlug: 'other-app' }, 'review-check-source'],
    [{ ...evidence().reviewCheck!, producerRunVerified: false }, 'review-check-source'],
    [{ ...evidence().reviewCheck!, executableVerified: false }, 'review-executable-untrusted'],
    [{ ...evidence().reviewCheck!, headSha: base }, 'review-check-source'],
    [{ ...evidence().reviewCheck!, externalId: '' }, 'review-check-source'],
    [{ ...evidence().reviewCheck!, externalId: `bugbot:43:${base}:${head}:default:14:1` }, 'review-check-source'],
    [{ ...evidence().reviewCheck!, externalId: `bugbot:42:${head}:${head}:default:14:1` }, 'review-check-source'],
  ])('does not use an older clean Bugbot card when the latest Review Check is %j', (reviewCheck, code) => {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current, reviewCheck }).code).toBe(code);
    expect(decidePullRequestApproval(policy, { ...current, reviewCheck,
      reviews: [{ id: 7, userId: 20, state: 'APPROVED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' }],
    }).code).toBe(code);
  });
  it('keeps a human changes request blocking after an earlier bot approval', () => {
    expect(decidePullRequestApproval(policy, { ...evidence(), reviews: [
      { id: 7, userId: 20, state: 'APPROVED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' },
      { id: 8, userId: 30, state: 'CHANGES_REQUESTED', commitId: head, submittedAt: '2026-01-01T00:01:00Z' },
    ] }).code).toBe('changes-requested');
  });
  it.each([
    [{ draft: true }, 'unsupported-pr'],
    [{ sameRepository: false }, 'unsupported-pr'],
    [{ filesComplete: false }, 'unsupported-pr'],
    [{ authorIsBot: true }, 'bot-author'],
    [{ authorId: 20 }, 'bot-author'],
    [{ linkedIssue: false }, 'linked-issue'],
    [{ changedPaths: ['.github/workflows/ci.yml'] }, 'protected-path'],
    [{ changedPaths: ['build/github_action/index.js'] }, 'protected-path'],
    [{ ignoredChangedPaths: ['src/feature.ts'] }, 'bugbot-ignored-path'],
    [{ rulesReadable: false }, 'unsafe-rules'],
    [{ dismissesStaleReviews: false }, 'unsafe-rules'],
    [{ mergeCommitVerified: false }, 'merge-ref-unavailable'],
    [{ requiredChecks: ['Copilot / Approval'] }, 'approval-check-cycle'],
    [{ requiredChecks: ['CI Check', 'Security Scan'] }, 'check-producer-unconfigured'],
    [{ bugbotSeverity: 'low' }, 'bugbot-configuration'],
    [{ bugbotDryRun: true }, 'bugbot-configuration'],
    [{ checks: [] }, 'check-missing'],
    [{ bugbot: undefined }, 'bugbot-missing'],
    [{ reviewHistoryComplete: false }, 'reviews-unavailable'],
  ])('does not approve when a fixed prerequisite fails', (change, code) => {
    expect(decidePullRequestApproval(policy, { ...evidence(), ...change }).code).toBe(code);
  });
  it.each([
    [{ targetRole: undefined }, 'target-role'],
    [{ targetRole: 'main' }, 'target-role'],
    [{ branchKind: undefined }, 'branch-kind'],
    [{ branchKind: 'chore' }, 'branch-kind'],
    [{ linkedIssue: false }, 'linked-issue'],
  ] as const)('distinguishes an unsupported scope fact as %s', (change, code) => {
    expect(decidePullRequestApproval(policy, { ...evidence(), ...change })).toMatchObject({ status: 'recommend', code });
  });
  it('reports the first scoped prerequisite without weakening eligibility', () => {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current, targetRole: undefined,
      branchKind: undefined, linkedIssue: false }).code).toBe('target-role');
    expect(decidePullRequestApproval(policy, { ...current, branchKind: undefined,
      linkedIssue: false }).code).toBe('branch-kind');
    expect(decidePullRequestApproval({ ...policy, requireLinkedIssue: false },
      { ...current, linkedIssue: false }).status).toBe('eligible');
  });
  it.each(['failure', 'neutral', 'skipped', 'cancelled'])('blocks a non-success CI conclusion: %s', conclusion => {
    const current = evidence();
    const checks = [{ ...current.checks[0], conclusion }];
    expect(decidePullRequestApproval(policy, { ...current, checks }).code).toBe('check-failed');
  });
  it('blocks a wrong App and a superseding failed retry', () => {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current,
      checks: [{ ...current.checks[0], sourceAppId: 2 }],
    }).code).toBe('check-source');
    expect(decidePullRequestApproval(policy, { ...current,
      checks: [...current.checks, { ...current.checks[0], runId: 51, conclusion: 'failure' }],
    }).code).toBe('check-failed');
  });
  it('accepts CI on the verified test merge and prefers its failure over a head-only success', () => {
    const current = evidence();
    const mergeCheck = { ...current.checks[0], headSha: testedMerge, runId: 51 };
    expect(decidePullRequestApproval(policy, { ...current, checks: [mergeCheck] }).status).toBe('eligible');
    expect(decidePullRequestApproval(policy, { ...current, checks: [current.checks[0], { ...mergeCheck, conclusion: 'failure' }] }).code)
      .toBe('check-failed');
  });
  it.each(['partial', 'failed', 'superseded', 'dry-run'])('rejects incomplete Bugbot evidence: %s', outcome => {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current, bugbot: { ...current.bugbot!, outcome } }).code).toBe('bugbot-incomplete');
  });
  it('blocks unknown and dismissed findings by default', () => {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current, bugbot: { ...current.bugbot!, unknown: 1 } }).code).toBe('bugbot-findings');
    expect(decidePullRequestApproval(policy, { ...current, bugbot: { ...current.bugbot!, dismissed: 1 } }).code).toBe('bugbot-findings');
    expect(decidePullRequestApproval({ ...policy, allowHumanDismissed: true }, {
      ...current, bugbot: { ...current.bugbot!, dismissed: 1 },
    }).status).toBe('eligible');
  });
  it('does not repeat a dismissed or existing bot review', () => {
    const current = evidence();
    const review = { id: 5, userId: 20, state: 'APPROVED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' };
    expect(decidePullRequestApproval(policy, { ...current, reviews: [review] }).status).toBe('already-approved');
    expect(decidePullRequestApproval(policy, { ...current, reviews: [{ ...review, state: 'DISMISSED' }] }).code).toBe('approval-dismissed');
    expect(decidePullRequestApproval(policy, { ...current, reviews: [review, { ...review, id: 6, state: 'DISMISSED' }] }).code).toBe('approval-dismissed');
    expect(decidePullRequestApproval(policy, { ...current, reviews: [review,
      { ...review, id: 6, state: 'COMMENTED', submittedAt: '2026-01-02T00:00:00Z' },
    ] }).code).toBe('existing-approval');
  });
  it('respects active human change requests and avoids a redundant human-approved review', () => {
    const current = evidence();
    const review = { id: 5, userId: 30, state: 'CHANGES_REQUESTED', commitId: head, submittedAt: '2026-01-01T00:00:00Z' };
    expect(decidePullRequestApproval(policy, { ...current, reviews: [review] }).code).toBe('changes-requested');
    expect(decidePullRequestApproval(policy, { ...current, reviews: [{ ...review, state: 'APPROVED' }] }).code).toBe('human-approved');
  });
  it('supports recommendation mode and strict numeric diff coverage', () => {
    const current = evidence();
    expect(decidePullRequestApproval({ ...policy, mode: 'recommend' }, current).code).toBe('recommend-mode');
    expect(decidePullRequestApproval({ ...policy, mode: 'recommend' }, { ...current,
      reviewCheck: { ...current.reviewCheck!, executableVerified: false },
    }).code).toBe('recommend-mode');
    expect(decidePullRequestApproval({ ...policy, mode: 'recommend' }, { ...current,
      reviewCheck: { ...current.reviewCheck!, executableVerified: false, producerRunVerified: false },
    }).code).toBe('review-check-source');
    const numeric: PullRequestApprovalPolicy = { ...policy, coverage: {
      mode: 'numeric', checkName: 'CI Check', minDiffPercent: 80, artifactWorkflowName: 'CI Check', reporterAttested: true,
    } };
    expect(decidePullRequestApproval(numeric, current).code).toBe('coverage-evidence');
    expect(decidePullRequestApproval(numeric, { ...current, numericCoverage: {
      headSha: head, baseSha: base, coveredChangedLines: 7, totalChangedLines: 10,
    } }).code).toBe('coverage-low');
    expect(decidePullRequestApproval(numeric, { ...current, numericCoverage: {
      headSha: head, baseSha: base, coveredChangedLines: 8, totalChangedLines: 10,
    } }).status).toBe('eligible');
  });
  it('exempts only a completely classified documentation diff from numeric line coverage', () => {
    const numeric: PullRequestApprovalPolicy = { ...policy, coverage: {
      mode: 'numeric', checkName: 'CI Check', minDiffPercent: 80, artifactWorkflowName: 'CI Check', reporterAttested: true,
    } };
    expect(isDocumentationOnlyDiff(['docs/feature.mdx', 'README.md'])).toBe(true);
    expect(isDocumentationOnlyDiff([])).toBe(false);
    expect(isDocumentationOnlyDiff(['docs/feature.mdx', 'src/example.ts'])).toBe(false);
    expect(isDocumentationOnlyDiff(['docs/hidden.ts'])).toBe(false);
    expect(decidePullRequestApproval(numeric, { ...evidence(), changedPaths: ['docs/feature.mdx'] }).status).toBe('eligible');
    expect(decidePullRequestApproval(numeric, { ...evidence(), changedPaths: ['docs/feature.mdx', 'src/example.ts'] }).code)
      .toBe('coverage-evidence');
  });
});


it('retaining a long report does not authorize a review whose other conversation or diff evidence is partial', () => {
  const retained = packReviewConversation([{ providerId: 'issue:7', kind: 'report', body: 'x'.repeat(5959) }]);
  expect(retained).toMatchObject({ retained: 1, truncated: 0 });
  for (const change of [{ coverage: 'partial' }, { outcome: 'partial' }]) {
    const current = evidence();
    expect(decidePullRequestApproval(policy, { ...current, bugbot: { ...current.bugbot!, ...change } }).code).toBe('bugbot-incomplete');
  }
  const current = evidence();
  expect(decidePullRequestApproval(policy, { ...current, changedPaths: ['.github/workflows/ci.yml'] }).code).toBe('protected-path');
});
