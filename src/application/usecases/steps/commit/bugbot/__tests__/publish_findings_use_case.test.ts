import { toPullRequestReviewOperationError } from '../../../../../../data/repository/pull_request/pull_request_review_error_metadata';
import { PullRequestReviewCommentCommandRepository } from '../../../../../../data/repository/pull_request/pull_request_review_comment_command_repository';
/**
 * Unit tests for publishFindings: issue comments (add/update), PR review comments (when file in prFiles), overflow.
 */

import { publishFindings as publishFindingsImpl, type PublishFindingsParam } from "../publish_findings_use_case";
import type { BugbotFinding } from '../../../../../../domain/bugbot/finding';
import type { BugbotContext } from "../types";
import type { BugbotReviewOperationContext } from '../bugbot_review_operation_context';

jest.mock("../../../../../../utils/logger", () => ({
    logDebugInfo: jest.fn(),
    logInfo: jest.fn(),
}));

const mockAddComment = jest.fn();
const mockUpdateComment = jest.fn();
const mockCreateReviewWithComments = jest.fn();
const mockUpdatePullRequestReviewComment = jest.fn();
const mockUnresolvePullRequestReviewThread = jest.fn();
const mockUpdatePullRequestReview = jest.fn();



function publishFindings(param: Omit<PublishFindingsParam, "ports">) {
    return publishFindingsImpl({
        ...param,
        ports: {
            issueComments: { addComment: mockAddComment, updateComment: mockUpdateComment },
            pullRequestComments: {
                createReviewWithComments: mockCreateReviewWithComments,
                updatePullRequestReviewComment: mockUpdatePullRequestReviewComment,
                unresolvePullRequestReviewThread: mockUnresolvePullRequestReviewThread,
            },
        },
    });
}

function finding(overrides: Partial<BugbotFinding> = {}): BugbotFinding {
    return {
        id: "f1",
        title: "Test",
        description: "Desc",
        fingerprint: 'fp-11111111',
        semanticFingerprint: 'sf-11111111',
        ...overrides,
    };
}

function baseContext(overrides: Partial<BugbotContext> = {}): BugbotContext {
    return {
        existingByFindingId: {},
        issueComments: [],
        canonicalPullRequest: {
            number: 50,
            state: 'open',
            draft: false,
            baseRepository: { owner: 'o', name: 'r' },
            headRepositoryOwner: 'o',
            headRef: 'feature/42',
            headSha: 'a'.repeat(40),
        },
        selectionReason: 'exact-head',
        coverage: { status: 'complete', sources: [] },
        eligibleResolutionIds: new Set(),
        previousFindingsBlock: "",
        prContext: null,
        unresolvedFindingsWithBody: [],
        ...overrides,
    };
}

const baseOperation: BugbotReviewOperationContext = {
    repository: { owner: 'o', name: 'r' },
    target: {
        issueNumber: 42,
        isPullRequest: true,
        pullRequestNumber: 50,
        headBranch: 'feature/42',
        commitBranch: 'feature/42',
        baseBranch: 'develop',
        pullRequestAction: 'synchronize',
        draft: false,
    },
    trigger: { kind: 'pull_request', headOwner: 'o' },
    ignorePatterns: [],
    organizationRules: [],
    locale: { issue: 'en-US', pullRequest: 'en-US' },
    analysis: {
        agentConfiguration: { provider: 'codex', model: 'model' },
        minimumSeverity: 'low',
        commentLimit: 20,
        reviewConfiguration: {
            publicationMode: 'publish',
            effort: 'default',
            reviewDrafts: false,
            traceRules: false,
            suggestedChanges: true,
            telemetry: true,
            failOnUnresolved: false,
        },
    },
};

describe("publishFindings", () => {
    beforeEach(() => {
        mockAddComment.mockReset().mockResolvedValue(undefined);
        mockUpdateComment.mockReset().mockResolvedValue(undefined);
        mockCreateReviewWithComments.mockReset().mockResolvedValue(undefined);
        mockUpdatePullRequestReviewComment.mockReset().mockResolvedValue(undefined);
        mockUnresolvePullRequestReviewThread.mockReset().mockResolvedValue(undefined);
        mockUpdatePullRequestReview.mockReset().mockResolvedValue(undefined);
    });

    it('publishes mixed findings through a strict batch-review provider without file-level drafts', async () => {
        const createReview = jest.fn(async (request: any) => {
            if (request.comments?.some((comment: any) => 'subject_type' in comment || !Number.isInteger(comment.line))) {
                throw { status: 422 };
            }
            return { data: { id: 17 } };
        });
        const repository = new PullRequestReviewCommentCommandRepository(
            { getClient: () => ({ rest: { pulls: { createReview, updateReview: jest.fn() } } }) },
            { getClient: () => ({ graphql: jest.fn() }) });
        mockCreateReviewWithComments.mockImplementation((pr, sha, body, comments) =>
            repository.createReviewWithComments('o', 'r', pr, sha, body, comments, 'token'));
        await expect(publishFindings({ operation: baseOperation,
            context: baseContext({ prContext: { prHeadSha: 'sha1',
                prFiles: [{ filename: 'src/product.ts', status: 'modified' }],
                pathToFirstDiffLine: { 'src/product.ts': 7 },
                pathToDiffLocations: { 'src/product.ts': [{ line: 7, side: 'RIGHT' }] } } }),
            findings: [finding({ id: 'exact', file: 'src/product.ts', line: 7 }),
                finding({ id: 'unanchored', file: 'src/product.ts', line: 699, description: 'Complete unanchored evidence.' })],
        })).resolves.toBeUndefined();
        expect(createReview).toHaveBeenCalledTimes(1);
        const request = createReview.mock.calls[0][0];
        expect(request.comments).toHaveLength(1);
        expect(request.comments[0]).toMatchObject({ path: 'src/product.ts', line: 7, side: 'RIGHT' });
        expect(request.body).toContain('Complete unanchored evidence.');
        expect(request.body).toContain('finding_id:"unanchored"');
        expect(request.body).toContain('src/product.ts:699');
    });

    it('keeps the trusted issue finding ID when its location fingerprint matches a new model ID', async () => {
        await publishFindings({ operation: baseOperation,
            context: baseContext({ existingByFindingId: { original: { issue: {
                commentId: 100, resolved: false, fingerprint: 'fp-11111111',
            } } } }), findings: [finding({ id: 'replacement' })] });
        expect(mockUpdateComment).toHaveBeenCalledWith(42, 100,
            expect.stringContaining('finding_id:"original"'), undefined);
        expect(mockAddComment).not.toHaveBeenCalled();
    });

    it('preserves an impossible current-line finding in the complete review body without a suggestion', async () => {
        await publishFindings({ operation: baseOperation,
            context: baseContext({ prContext: { prHeadSha: 'sha1',
                prFiles: [{ filename: 'src/spotify.py', status: 'modified' }], pathToFirstDiffLine: { 'src/spotify.py': 72 },
                pathToDiffLocations: { 'src/spotify.py': [{ line: 72, side: 'RIGHT' }] } } }),
            findings: [finding({ file: 'src/spotify.py', line: 669, endLine: 670, suggestedCode: 'unsafe suggestion' })] });
        const [, , body, drafts] = mockCreateReviewWithComments.mock.calls[0];
        expect(drafts).toEqual([]);
        expect(body).toContain('src/spotify.py:669');
        expect(body).toContain('finding_id:"f1"');
        expect(body).not.toContain('```suggestion');
    });

    it("adds issue comment for new finding", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [finding()],
        });

        expect(mockAddComment).toHaveBeenCalledTimes(1);
        expect(mockAddComment).toHaveBeenCalledWith(42, expect.stringContaining("## Test"), undefined);
        expect(mockUpdateComment).not.toHaveBeenCalled();
    });

    it("publishes a PR-only finding without calling the issue API", async () => {
        await publishFindings({
            operation: {
                ...baseOperation,
                target: { ...baseOperation.target, issueNumber: -1 },
            },
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/foo.ts": 5 },
                },
            }),
            findings: [finding({ file: "src/foo.ts" })],
        });

        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
    });

    it("updates issue comment when finding already has issueCommentId", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        issue: {
                            commentId: 100,
                            resolved: false,
                            fingerprint: "fp-11111111",
                            semanticFingerprint: "sf-11111111",
                        },
                    },
                },
            }),
            findings: [finding()],
        });

        expect(mockUpdateComment).toHaveBeenCalledWith(42, 100, expect.any(String), undefined);
        expect(mockAddComment).not.toHaveBeenCalled();
    });

    it("creates PR review comment when finding.file is in prFiles", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/foo.ts": 5 },
                },
            }),
            findings: [finding({ file: "src/foo.ts", line: 10 })],
        });

        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.stringContaining("## 🤖 Bugbot review"),
            expect.arrayContaining([
                expect.objectContaining({ path: "src/foo.ts", line: 5, body: expect.any(String) }),
            ]),
        );
        expect(mockCreateReviewWithComments.mock.calls[0][2]).toContain('Bugbot review snapshot');
        expect(mockCreateReviewWithComments.mock.calls[0][2]).not.toContain('active potential problem');
    });

    it('traces included, truncated, and omitted rule sources in the review summary without rule contents', async () => {
        const operation = {
            ...baseOperation,
            analysis: {
                ...baseOperation.analysis,
                reviewConfiguration: {
                    ...baseOperation.analysis.reviewConfiguration,
                    traceRules: true,
                },
            },
        } as typeof baseOperation;
        await publishFindings({
            operation,
            context: baseContext({
                reviewRuleSources: [
                    'organization:1',
                    'path:src/.copilot/BUGBOT.md (truncated)',
                ],
                omittedReviewRules: 2,
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: { 'src/foo.ts': 5 },
                },
            }),
            findings: [finding({ file: 'src/foo.ts' })],
        });

        const summary = mockCreateReviewWithComments.mock.calls[0][2] as string;
        expect(summary).toContain('### Review configuration');
        expect(summary).toContain('| `organization:1` | included |');
        expect(summary).toContain('| `path:src/.copilot/BUGBOT.md` | truncated |');
        expect(summary).toContain('2 omitted by duplicate, empty, or combined-budget policy');
        expect(summary).not.toContain('team rule content');
    });

    it('renders a suggested change only on an exact RIGHT-side line anchor', async () => {
        const operation = {
            ...baseOperation,
            analysis: {
                ...baseOperation.analysis,
                reviewConfiguration: {
                    ...baseOperation.analysis.reviewConfiguration,
                    suggestedChanges: true,
                },
            },
        } as typeof baseOperation;
        await publishFindings({
            operation,
            context: baseContext({
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: { 'src/foo.ts': 10 },
                    pathToDiffLocations: { 'src/foo.ts': [{ line: 10, side: 'RIGHT' }] },
                },
            }),
            findings: [finding({ file: 'src/foo.ts', line: 10, suggestedCode: 'return safeValue;' })],
        });

        expect(mockCreateReviewWithComments.mock.calls[0][3][0].body).toContain('```suggestion\nreturn safeValue;');
    });

    it('does not render a suggested change on a LEFT-side line anchor', async () => {
        const operation = {
            ...baseOperation,
            analysis: {
                ...baseOperation.analysis,
                reviewConfiguration: {
                    ...baseOperation.analysis.reviewConfiguration,
                    suggestedChanges: true,
                },
            },
        } as typeof baseOperation;
        await publishFindings({
            operation,
            context: baseContext({
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: {},
                    pathToDiffLocations: { 'src/foo.ts': [{ line: 10, side: 'LEFT' }] },
                },
            }),
            findings: [finding({ file: 'src/foo.ts', line: 10, suggestedCode: 'return unsafe;' })],
        });

        expect(mockCreateReviewWithComments.mock.calls[0][3][0].body).not.toContain('```suggestion');
    });

    it("publishes an exact multi-line diff range when both endpoints are addressable", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/foo.ts": 10 },
                    pathToDiffLocations: {
                        "src/foo.ts": [10, 11, 12].map((line) => ({ line, side: "RIGHT" as const })),
                    },
                },
            }),
            findings: [finding({ file: "src/foo.ts", line: 10, endLine: 12 })],
        });

        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.any(String),
            [expect.objectContaining({
                path: "src/foo.ts",
                line: 12,
                side: "RIGHT",
                startLine: 10,
                startSide: "RIGHT",
            })],
        );
    });

    it("keeps a finding inside the review when its reported file is not in the PR", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/bar.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/bar.ts": 3 },
                },
            }),
            findings: [finding({ file: "src/foo.ts" })],
        });

        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.stringContaining("src/foo.ts"),
            [expect.objectContaining({
                path: "src/bar.ts",
                line: 3,
                body: expect.stringContaining("Review-level finding"),
            })],
        );
    });

    it("uses pathToFirstDiffLine when finding has no line", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/a.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/a.ts": 20 },
                },
            }),
            findings: [finding({ id: "f2", file: "src/a.ts" })],
        });

        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.stringContaining("## 🤖 Bugbot review"),
            expect.arrayContaining([
                expect.objectContaining({ path: "src/a.ts", line: 20 }),
            ]),
        );
    });

    it("updates existing PR review comment when finding has prCommentId for same PR", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        pullRequest: {
                            commentIdentity: "PRRC_300",
                            pullRequestNumber: 50,
                            resolved: false,
                            fingerprint: "fp-11111111",
                            semanticFingerprint: "sf-11111111",
                        },
                    },
                },
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: {},
                },
            }),
            findings: [finding({ file: "src/foo.ts" })],
        });

        expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledWith(
            "PRRC_300",
            expect.any(String),
        );
        expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it('does not duplicate an active finding already stored in a Review summary', async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({ existingByFindingId: {
                f1: { reviewSummary: { reviewIdentity: '77', pullRequestNumber: 50, resolved: false,
                    fingerprint: 'fp-11111111', semanticFingerprint: 'sf-11111111' } },
            } }),
            findings: [finding({ file: 'src/foo.ts', line: 12 })],
        });

        expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
        expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
    });

    it("persists the open marker before reopening a finding that is active again", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        pullRequest: {
                            commentIdentity: "PRRC_resolved",
                            pullRequestNumber: 50,
                            resolved: true,
                            fingerprint: "fp-11111111",
                            semanticFingerprint: "sf-11111111",
                        },
                    },
                },
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: {},
                },
            }),
            findings: [finding({ file: "src/foo.ts" })],
        });

        expect(mockUnresolvePullRequestReviewThread).toHaveBeenCalledWith(
            50, "PRRC_resolved",
        );
        expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledTimes(1);
        expect(mockUpdatePullRequestReviewComment.mock.invocationCallOrder[0]).toBeLessThan(
            mockUnresolvePullRequestReviewThread.mock.invocationCallOrder[0],
        );
    });

    it('does not let model output silently reopen a human dismissal', async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        pullRequest: {
                            commentIdentity: 'PRRC_dismissed',
                            pullRequestNumber: 50,
                            resolved: true,
                            threadResolved: true,
                            resolution: 'dismissed',
                            fingerprint: 'fp-11111111',
                            semanticFingerprint: 'sf-11111111',
                        },
                    },
                },
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: { 'src/foo.ts': 5 },
                },
            }),
            findings: [finding({ file: 'src/foo.ts', line: 5 })],
        });

        expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
        expect(mockUnresolvePullRequestReviewThread).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

    it("adds overflow comment when overflowCount > 0", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [finding()],
            overflowCount: 3,
            overflowTitles: ["Extra 1", "Extra 2", "Extra 3"],
        });

        expect(mockAddComment).toHaveBeenCalledTimes(2);
        const overflowCall = mockAddComment.mock.calls.find(
            (c: unknown[]) => (c[1] as string).includes("More findings")
        );
        expect(overflowCall).toBeDefined();
        expect(overflowCall[1]).toContain("3");
        expect(overflowCall[1]).toContain("Extra 1");
    });

    it("adds overflow comment with 'and N more' when overflowTitles length > 15", async () => {
        const manyTitles = Array.from({ length: 20 }, (_, i) => `Finding ${i}`);
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [],
            overflowCount: 20,
            overflowTitles: manyTitles,
        });

        const overflowCall = mockAddComment.mock.calls.find(
            (c: unknown[]) => (c[1] as string).includes("More findings")
        );
        expect(overflowCall).toBeDefined();
        expect(overflowCall[1]).toContain("5 more");
        expect(overflowCall[1]).toContain("Finding 0");
        expect(overflowCall[1]).not.toContain("Finding 19");
    });

    it('renders localized overflow inside the PR review summary without an issue comment', async () => {
        await publishFindings({
            operation: {
                ...baseOperation,
                target: { ...baseOperation.target, issueNumber: -1 },
                locale: { issue: 'en-US', pullRequest: 'es-ES' },
            },
            context: baseContext({
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: { 'src/foo.ts': 5 },
                },
            }),
            findings: [],
            overflowCount: 20,
            overflowTitles: ['', 'Extra 2'],
        });

        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
        const summary = mockCreateReviewWithComments.mock.calls[0][2] as string;
        expect(summary).toContain('copilot-bugbot-review-overflow');
        expect(summary).toContain('Se detectaron **20** hallazgos adicionales.');
        expect(summary).toContain('y 18 más.');
        expect(summary).toContain('- Problema potencial');
    });

    it('omits the review-configuration section when tracing has no rule evidence', async () => {
        const operation = {
            ...baseOperation,
            analysis: {
                ...baseOperation.analysis,
                reviewConfiguration: {
                    ...baseOperation.analysis.reviewConfiguration,
                    traceRules: true,
                },
            },
        } as typeof baseOperation;

        await publishFindings({
            operation,
            context: baseContext({
                reviewRuleSources: undefined,
                omittedReviewRules: undefined,
                prContext: {
                    prHeadSha: 'sha1',
                    prFiles: [{ filename: 'src/foo.ts', status: 'modified' }],
                    pathToFirstDiffLine: { 'src/foo.ts': 5 },
                },
            }),
            findings: [finding({ file: 'src/foo.ts', title: '' })],
        });

        expect(mockCreateReviewWithComments.mock.calls[0][2])
            .not.toContain('### Review configuration');
    });

    it("uses commitSha for watermark and passes commitSha to addComment when provided", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [finding()],
            commitSha: "abc123",
        });

        expect(mockAddComment).toHaveBeenCalledWith(
            42,
            expect.any(String),
            { commitSha: "abc123" }
        );
    });

    it("passes commitSha to updateComment when finding has issueCommentId and commitSha is provided", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        issue: {
                            commentId: 100,
                            resolved: false,
                            fingerprint: "fp-11111111",
                            semanticFingerprint: "sf-11111111",
                        },
                    },
                },
            }),
            findings: [finding()],
            commitSha: "def456",
        });

        expect(mockUpdateComment).toHaveBeenCalledWith(
            42,
            100,
            expect.any(String),
            { commitSha: "def456" }
        );
    });

    it("keeps a finding in the review summary when the PR has no commentable diff line", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/b.ts", status: "modified" }],
                    pathToFirstDiffLine: {},
                },
            }),
            findings: [finding({ id: "f2", file: "src/b.ts" })],
        });

        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.stringContaining("### Review-level findings"),
            [],
        );
    });

    it("creates new PR review comment when existing prCommentId is for a different PR", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                existingByFindingId: {
                    f1: {
                        pullRequest: {
                            commentIdentity: "PRRC_300",
                            pullRequestNumber: 99,
                            resolved: false,
                            fingerprint: "fp-11111111",
                            semanticFingerprint: "sf-11111111",
                        },
                    },
                },
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/foo.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/foo.ts": 1 },
                },
            }),
            findings: [finding({ file: "src/foo.ts" })],
        });

        expect(mockUpdatePullRequestReviewComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledWith(
            50,
            "sha1",
            expect.stringContaining("## 🤖 Bugbot review"),
            expect.arrayContaining([
                expect.objectContaining({ path: "src/foo.ts", body: expect.any(String) }),
            ]),
        );
    });

    it("adds overflow comment with no titles list when overflowTitles is empty", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [],
            overflowCount: 2,
            overflowTitles: [],
        });

        const overflowCall = mockAddComment.mock.calls.find(
            (c: unknown[]) => (c[1] as string).includes("More findings")
        );
        expect(overflowCall).toBeDefined();
        expect(overflowCall[1]).toContain("**2**");
        expect(overflowCall[1]).not.toMatch(/\n- /);
    });

    it("passes commitSha to addComment when adding overflow comment", async () => {
        await publishFindings({
            operation: baseOperation,
            context: baseContext(),
            findings: [],
            overflowCount: 1,
            overflowTitles: [],
            commitSha: "overflow-sha",
        });

        const overflowCall = mockAddComment.mock.calls.find(
            (c: unknown[]) => (c[1] as string).includes("More findings")
        );
        expect(overflowCall).toBeDefined();
        expect(overflowCall[2]).toEqual({ commitSha: "overflow-sha" });
    });

    it("publishes findings without a reported file in the same summarized review", async () => {
        const { logInfo } = await import("../../../../../../utils/logger");
        (logInfo as jest.Mock).mockClear();
        await publishFindings({
            operation: baseOperation,
            context: baseContext({
                prContext: {
                    prHeadSha: "sha1",
                    prFiles: [{ filename: "src/only.ts", status: "modified" }],
                    pathToFirstDiffLine: { "src/only.ts": 4 },
                },
            }),
            findings: [
                finding({ id: "no-file", file: undefined }),
                finding({ id: "empty-file", file: "" }),
                finding({ id: "whitespace-file", file: "   " }),
            ],
        });

        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockCreateReviewWithComments).toHaveBeenCalledTimes(1);
        expect(mockCreateReviewWithComments.mock.calls[0][3]).toHaveLength(3);
        expect(mockCreateReviewWithComments.mock.calls[0][3]).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ path: "src/only.ts", line: 4 }),
            ]),
        );
    });
    it('reports exact batch publication operation and safe provider metadata', async () => {
        mockCreateReviewWithComments.mockRejectedValue(toPullRequestReviewOperationError({ status: 403,
            response: { headers: { 'x-github-request-id': 'AB12:34CD' }, data: 'PRIVATE' } }, 'publish-comments'));
        await expect(publishFindings({ operation: baseOperation,
            context: baseContext({ prContext: { prHeadSha: 'sha1',
                prFiles: [{ filename: 'src/foo.ts', status: 'modified' }], pathToFirstDiffLine: { 'src/foo.ts': 5 } } }),
            findings: [finding({ file: 'src/foo.ts' }), finding({ id: 'f2', file: 'src/foo.ts' })],
        })).rejects.toMatchObject({ code: 'authorization.denied', diagnostic: { stage: 'publication', operation: 'publish-comments',
            findingId: 'f1', affectedCount: 2, providerStatus: 'http-403', providerReference: 'AB12:34CD' } });
    });

    it('identifies an existing finding when updating its native comment fails', async () => {
        mockUpdatePullRequestReviewComment.mockRejectedValue(toPullRequestReviewOperationError({ status: 503 }, 'update-comment'));
        await expect(publishFindings({ operation: baseOperation,
            context: baseContext({ existingByFindingId: { f1: { pullRequest: { commentIdentity: 'PRRC_1', pullRequestNumber: 50, resolved: false, fingerprint: 'fp-11111111' } } },
                prContext: { prHeadSha: 'sha1', prFiles: [{ filename: 'src/foo.ts', status: 'modified' }], pathToFirstDiffLine: { 'src/foo.ts': 5 } } }),
            findings: [finding()],
        })).rejects.toMatchObject({ diagnostic: { stage: 'publication', operation: 'update-comment', findingId: 'f1', providerStatus: 'http-503' } });
    });

    it('excludes already-updated findings from a failed review creation batch', async () => {
        mockCreateReviewWithComments.mockRejectedValue(toPullRequestReviewOperationError({ status: 503 }, 'publish-comments'));
        await expect(publishFindings({ operation: baseOperation,
            context: baseContext({ existingByFindingId: { f1: { pullRequest: { commentIdentity: 'PRRC_1', pullRequestNumber: 50,
                resolved: false, fingerprint: 'fp-11111111' } } },
                prContext: { prHeadSha: 'sha1', prFiles: [{ filename: 'src/foo.ts', status: 'modified' }], pathToFirstDiffLine: { 'src/foo.ts': 5 } } }),
            findings: [finding(), finding({ id: 'f2', fingerprint: 'fp-22222222', semanticFingerprint: 'sf-22222222' })],
        })).rejects.toMatchObject({ diagnostic: { findingId: 'f2', affectedCount: 1 } });
        expect(mockUpdatePullRequestReviewComment).toHaveBeenCalledTimes(1);
    });

    it('reports the overflow count without inventing a finding ID for an overflow-only review', async () => {
        mockCreateReviewWithComments.mockRejectedValue(toPullRequestReviewOperationError({ status: 503 }, 'publish-comments'));
        await expect(publishFindings({ operation: baseOperation,
            context: baseContext({ prContext: { prHeadSha: 'sha1', prFiles: [], pathToFirstDiffLine: {} } }),
            findings: [], overflowCount: 7, overflowTitles: ['Overflow'],
        })).rejects.toMatchObject({ diagnostic: { findingId: 'unavailable', affectedCount: 7 } });
    });

    it('keeps issue-comment failures outside the PR mutation diagnostic path', async () => {
        const cause = new Error('issue adapter failure');
        mockAddComment.mockRejectedValue(cause);
        await expect(publishFindings({ operation: baseOperation, context: baseContext(), findings: [finding()] }))
            .rejects.toBe(cause);
        expect(mockCreateReviewWithComments).not.toHaveBeenCalled();
    });

});
