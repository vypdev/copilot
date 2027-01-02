import {
  markFindingsResolved as markFindingsResolvedImpl,
  type MarkFindingsResolvedParam,
} from "../mark_findings_resolved_use_case";
import type {
  BugbotContext,
} from "../types";
import type { ExistingByFindingId } from '../../../../../../domain/bugbot/finding';
import { buildMarker, parseMarker } from '../../../../../policies/bugbot_finding_marker_policy';
import type { BugbotContextSelectionContext } from '../bugbot_review_operation_context';

jest.mock("../../../../../ports/logging_ports", () => ({
  logInfo: jest.fn(),
  logDebugInfo: jest.fn(),
  logError: jest.fn(),
}));

const mockUpdateComment = jest.fn();
const mockListPrReviewComments = jest.fn();
const mockListPrReviews = jest.fn();
const mockUpdatePrReviewComment = jest.fn();
const mockUpdatePrReview = jest.fn();
const mockResolveThread = jest.fn();
const mockUnresolveThread = jest.fn();
const marker = (resolved: boolean) => buildMarker('f1', resolved, 'fp-11111111', 'sf-11111111');

function markFindingsResolved(param: Omit<MarkFindingsResolvedParam, "ports">) {
  return markFindingsResolvedImpl({
    ...param,
    ports: {
      issueComments: { updateComment: mockUpdateComment },
      pullRequestComments: {
        listPullRequestReviewComments: mockListPrReviewComments,
        listPullRequestReviews: mockListPrReviews,
        updatePullRequestReviewComment: mockUpdatePrReviewComment,
        updatePullRequestReview: mockUpdatePrReview,
        resolvePullRequestReviewThread: mockResolveThread,
        unresolvePullRequestReviewThread: mockUnresolveThread,
      },
    },
  });
}

function baseOperation(): BugbotContextSelectionContext {
  return {
    repository: { owner: 'o', name: 'r' },
    target: {
      issueNumber: 1,
      isPullRequest: false,
      pullRequestNumber: -1,
      headBranch: 'feature/1',
      commitBranch: 'feature/1',
      baseBranch: 'develop',
      pullRequestAction: '',
      draft: false,
    },
    trigger: { kind: 'push', headOwner: 'o' },
    trustedAuthorLogin: 'bugbot',
    ignorePatterns: [],
    organizationRules: [],
  };
}

function baseContext(overrides: Partial<BugbotContext> = {}): BugbotContext {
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

function issueFinding(commentId: number, resolved: boolean): ExistingByFindingId {
  return { f1: { issue: { commentId, resolved } } };
}

function pullRequestFinding(
  commentIdentity: string,
  resolved: boolean,
  pullRequestNumber = 5,
  threadResolved?: boolean,
): ExistingByFindingId {
  return {
    f1: {
      pullRequest: {
        commentIdentity,
        pullRequestNumber,
        resolved,
        ...(threadResolved === undefined ? {} : { threadResolved }),
      },
    },
  };
}

const unresolvedBody =
  `## Finding\n\n${marker(false)}`;
const resolvedBody =
  `## Finding\n\n${marker(true)}`;

function prComment(identity: string, body = unresolvedBody) {
  return { id: 201, identity, body };
}

describe("markFindingsResolved", () => {
  beforeEach(() => {
    const { logError } = require("../../../../../ports/logging_ports");
    logError.mockReset();
    mockUpdateComment.mockReset().mockResolvedValue(undefined);
    mockListPrReviewComments.mockReset().mockResolvedValue([]);
    mockListPrReviews.mockReset().mockResolvedValue([]);
    mockUpdatePrReviewComment.mockReset().mockResolvedValue(undefined);
    mockUpdatePrReview.mockReset().mockResolvedValue(undefined);
    mockResolveThread.mockReset().mockResolvedValue(undefined);
    mockUnresolveThread.mockReset().mockResolvedValue(undefined);
  });

  it('marks only the trusted review-summary finding fixed and preserves the original review text', async () => {
    const body = `Original evidence.\n${marker(false)}`;
    mockListPrReviews.mockResolvedValue([{ identity: '77', authorLogin: 'bugbot', body }]);
    const context = baseContext({ existingByFindingId: {
      f1: { reviewSummary: { reviewIdentity: '77', pullRequestNumber: 5, resolved: false } },
    } });

    const errors = await markFindingsResolved({
      operation: baseOperation(), context, resolvedFindingIds: new Set(['f1']),
    });

    expect(errors).toEqual([]);
    expect(mockUpdatePrReview).toHaveBeenCalledTimes(1);
    const [number, identity, updated] = mockUpdatePrReview.mock.calls[0];
    expect([number, identity]).toEqual([5, '77']);
    expect(updated).toContain('Original evidence.');
    expect(parseMarker(updated)).toEqual([expect.objectContaining({ findingId: 'f1', resolved: true, resolution: 'fixed' })]);
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
    expect(mockResolveThread).not.toHaveBeenCalled();
  });

  it('leaves an active or untrusted review-summary finding unchanged', async () => {
    const context = baseContext({ existingByFindingId: {
      f1: { reviewSummary: { reviewIdentity: '77', pullRequestNumber: 5, resolved: false } },
    } });
    mockListPrReviews.mockResolvedValue([{ identity: '77', authorLogin: 'outside-user', body: marker(false) }]);
    expect(await markFindingsResolved({ operation: baseOperation(), context, resolvedFindingIds: new Set() })).toEqual([]);
    expect(mockListPrReviews).not.toHaveBeenCalled();
    const errors = await markFindingsResolved({ operation: baseOperation(), context, resolvedFindingIds: new Set(['f1']) });
    expect(errors).toHaveLength(1);
    expect(mockUpdatePrReview).not.toHaveBeenCalled();
  });

  it('fails closed on a changed Review-summary marker or a rejected update', async () => {
    const context = baseContext({ existingByFindingId: {
      f1: { reviewSummary: { reviewIdentity: '77', pullRequestNumber: 5, resolved: false,
        fingerprint: 'fp-11111111', semanticFingerprint: 'sf-11111111' } },
    } });
    const input = { operation: baseOperation(), context, resolvedFindingIds: new Set(['f1']) };
    mockListPrReviews.mockResolvedValue([{ identity: '77', authorLogin: 'bugbot',
      body: `Changed finding.\n${buildMarker('f1', false, 'fp-22222222', 'sf-22222222')}` }]);
    expect(await markFindingsResolved(input)).toHaveLength(1);
    expect(mockUpdatePrReview).not.toHaveBeenCalled();

    mockListPrReviews.mockResolvedValue([{ identity: '77', authorLogin: 'bugbot', body: unresolvedBody }]);
    mockUpdatePrReview.mockRejectedValue(new Error('provider update unavailable'));
    expect(await markFindingsResolved(input)).toHaveLength(1);
    expect(mockUpdatePrReview).toHaveBeenCalledTimes(1);
  });

  it("does not mutate an issue destination that is already resolved", async () => {
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: issueFinding(100, true),
        issueComments: [{ id: 100, body: resolvedBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toEqual([]);
    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  it("leaves a human-unresolved resolved marker for explicit verification", async () => {
    const identity = "PRRC_repair";
    mockListPrReviewComments.mockResolvedValue([
      prComment(identity, resolvedBody),
    ]);

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: pullRequestFinding(identity, true, 5, false),
      }),
      resolvedFindingIds: new Set(),
    });

    expect(errors).toEqual([]);
    expect(mockResolveThread).not.toHaveBeenCalled();
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
  });

  it("does not touch a marked PR thread that GitHub already reports as resolved", async () => {
    const identity = "PRRC_resolved";

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: pullRequestFinding(identity, true, 5, true),
      }),
      resolvedFindingIds: new Set(),
    });

    expect(errors).toEqual([]);
    expect(mockListPrReviewComments).not.toHaveBeenCalled();
    expect(mockResolveThread).not.toHaveBeenCalled();
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
  });

  it('persists a human dismissal marker on the next reconciliation', async () => {
    const identity = 'PRRC_dismissed';
    mockListPrReviewComments.mockResolvedValue([prComment(identity, unresolvedBody)]);
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: {
          f1: {
            pullRequest: {
              commentIdentity: identity,
              pullRequestNumber: 5,
              resolved: true,
              threadResolved: true,
              threadResolvedByLogin: 'maintainer',
              resolution: 'dismissed',
            },
          },
        },
      }),
      resolvedFindingIds: new Set(),
    });
    expect(errors).toEqual([]);
    expect(mockUpdatePrReviewComment).toHaveBeenCalledWith(
      identity, expect.stringContaining('finding_resolution:"dismissed"'),
    );
    expect(mockResolveThread).toHaveBeenCalledWith(5, identity);
  });

  it('repairs a bot-owned partial reopen toward the open marker', async () => {
    const identity = 'PRRC_reopen';
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: {
          f1: {
            pullRequest: {
              commentIdentity: identity,
              pullRequestNumber: 5,
              resolved: false,
              threadResolved: true,
              threadResolvedByLogin: 'bugbot[bot]',
              verificationRequired: true,
            },
          },
        },
      }),
      resolvedFindingIds: new Set(),
    });
    expect(errors).toEqual([]);
    expect(mockUnresolveThread).toHaveBeenCalledWith(5, identity);
    expect(mockResolveThread).not.toHaveBeenCalled();
  });

  it('re-resolves a human-unresolved finding after the agent verifies the fix', async () => {
    const identity = 'PRRC_verification';
    mockListPrReviewComments.mockResolvedValue([prComment(identity, resolvedBody)]);
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: {
          f1: {
            pullRequest: {
              commentIdentity: identity,
              pullRequestNumber: 5,
              resolved: true,
              threadResolved: false,
              resolution: 'fixed',
              verificationRequired: true,
            },
          },
        },
      }),
      resolvedFindingIds: new Set(['f1']),
    });
    expect(errors).toEqual([]);
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
    expect(mockResolveThread).toHaveBeenCalledWith(5, identity);
  });

  it("does not mutate a pending destination absent from the canonical resolved set", async () => {
    await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: issueFinding(100, false),
        issueComments: [{ id: 100, body: unresolvedBody }],
      }),
      resolvedFindingIds: new Set(),
    });

    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  it("updates finding metadata without rewriting unrelated trailing content", async () => {
    const fullBody = `${unresolvedBody}\n\n${"x".repeat(15000)}\n\n<sup>Made with ❤️ by [vypdev/copilot](https://github.com/marketplace/actions/copilot-github-with-super-powers)</sup>`;

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: issueFinding(100, false),
        issueComments: [{ id: 100, body: fullBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toEqual([]);
    const updatedBody = mockUpdateComment.mock.calls[0][2] as string;
    expect(updatedBody).toContain("x".repeat(15000));
    expect(updatedBody).toMatch(/resolved:true/);
    expect(updatedBody).toContain("Made with ❤️ by");
  });

  it("retries only the pending issue destination after PR and thread resolution succeeded", async () => {
    const identity = "PRRC_partial";
    mockListPrReviewComments.mockResolvedValue([
      prComment(identity, resolvedBody),
    ]);
    const existing: ExistingByFindingId = {
      f1: {
        issue: { commentId: 100, resolved: false },
        pullRequest: {
          commentIdentity: identity,
          pullRequestNumber: 5,
          resolved: true,
          threadResolved: true,
        },
      },
    };

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: existing,
        issueComments: [{ id: 100, body: unresolvedBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toEqual([]);
    expect(mockResolveThread).not.toHaveBeenCalled();
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
  });

  it("updates the marker by opaque identity before resolving its PR thread and issue", async () => {
    const identity = "PRRC_9223372036854775807";
    mockListPrReviewComments.mockResolvedValue([prComment(identity)]);
    const existing: ExistingByFindingId = {
      f1: {
        issue: { commentId: 100, resolved: false },
        pullRequest: {
          commentIdentity: identity,
          pullRequestNumber: 6,
          resolved: false,
        },
      },
    };

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: existing,
        issueComments: [{ id: 100, body: unresolvedBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toEqual([]);
    expect(mockResolveThread).toHaveBeenCalledWith(6, identity);
    expect(mockUpdatePrReviewComment).toHaveBeenCalledWith(
      identity,
      expect.stringMatching(/resolved:true/),
    );
    expect(mockUpdatePrReviewComment.mock.invocationCallOrder[0]).toBeLessThan(
      mockResolveThread.mock.invocationCallOrder[0],
    );
    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
  });

  it("returns a semantic issue error when its full comment is unavailable", async () => {
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: issueFinding(999, false),
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors.map((error) => error.message)).toEqual([
      "Unable to mark an issue finding as resolved.",
    ]);
  });

  it("returns a semantic PR error when its identity is absent from the fresh list", async () => {
    mockListPrReviewComments.mockResolvedValue([
      prComment("PRRC_other"),
    ]);

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: pullRequestFinding("PRRC_missing", false),
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors.map((error) => error.message)).toEqual([
      expect.stringContaining("finding=f1"),
    ]);
    expect(mockResolveThread).not.toHaveBeenCalled();
  });

  it("does not resolve a thread when the matching PR marker is absent", async () => {
    const identity = "PRRC_plain";
    mockListPrReviewComments.mockResolvedValue([
      prComment(identity, "plain text without marker"),
    ]);

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: pullRequestFinding(identity, false),
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toHaveLength(1);
    expect(mockResolveThread).not.toHaveBeenCalled();
    expect(mockUpdatePrReviewComment).not.toHaveBeenCalled();
  });

  it("treats an already-resolved issue marker as idempotent even if context was stale", async () => {
    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: issueFinding(100, false),
        issueComments: [{ id: 100, body: resolvedBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors).toEqual([]);
    expect(mockUpdateComment).not.toHaveBeenCalled();
  });

  it("accumulates independent sanitized PR and issue provider errors", async () => {
    const { logError } = require("../../../../../ports/logging_ports");
    const identity = "PRRC_failure";
    mockListPrReviewComments.mockResolvedValue([prComment(identity)]);
    mockUpdatePrReviewComment.mockRejectedValue(
      new Error("PR API error secret-token"),
    );
    mockUpdateComment.mockRejectedValue(
      new Error("issue API error secret-token"),
    );
    const existing: ExistingByFindingId = {
      f1: {
        issue: { commentId: 100, resolved: false },
        pullRequest: {
          commentIdentity: identity,
          pullRequestNumber: 5,
          resolved: false,
        },
      },
    };

    const errors = await markFindingsResolved({
      operation: baseOperation(),
      context: baseContext({
        existingByFindingId: existing,
        issueComments: [{ id: 100, body: unresolvedBody }],
      }),
      resolvedFindingIds: new Set(["f1"]),
    });

    expect(errors.map((error) => error.message)).toEqual([
      expect.stringContaining("finding=f1"),
      "Unable to mark an issue finding as resolved.",
    ]);
    expect(JSON.stringify(errors)).not.toContain("secret-token");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("secret-token");
  });
});
