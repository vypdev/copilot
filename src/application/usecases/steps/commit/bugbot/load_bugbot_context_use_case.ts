import type { BugbotReviewSourcePort } from '../../../../ports/bugbot_review_source_ports';
import { BugbotReviewCompletenessError, type BugbotFramedReviewSource } from '../../../../../domain/bugbot/framed_review';
import { sameBugbotFramedPullRequest, bugbotFramedSourceMatchesPullRequest } from '../../../../policies/bugbot_framed_identity_policy';
import { projectBugbotFramedSnapshot } from '../../../../policies/bugbot_framed_snapshot_policy';
import { ApplicationError } from "../../../../errors/application_error";
import type { BoundBugbotContextReadPorts } from "../../../../ports/bugbot_context_ports";
import type { PullRequestReviewComment, PullRequestReviewSummary } from "../../../../ports/pull_request_review_comment_ports";
import { runWithConcurrencyLimit } from "../../../../policies/bounded_concurrency_policy";
import {
  completeBugbotSourceCoverage,
  selectCanonicalBugbotPullRequest,
  summarizeBugbotCoverage,
  type BugbotCanonicalPullRequestSelection,
  type BugbotPullRequestIdentity,
  type BugbotSourceCoverage,
} from "../../../../../domain/bugbot/context";
import { logDebugInfo } from "../../../../ports/logging_ports";
import {
  collectPreviousBugbotFindings,
  parseBugbotFindingComments,
  parseBugbotReviewSummaryFindings,
  type BugbotComment,
} from "./bugbot_finding_context";
import { buildPreviousFindingsContext } from "./bugbot_previous_findings_context";
import {
  BugbotDiffPlanLimitError,
  buildReviewDiffPlan,
} from "../../../../policies/bugbot_diff_partition_policy";
import { buildReviewConversationContext } from "./bugbot_review_context";
import { fileMatchesIgnorePatterns } from "../../../../policies/file_ignore_policy";
import { buildBugbotReviewRuleSet } from "./bugbot_review_rules";
import type { BugbotContextRequest } from "./bugbot_context_request";
import type { BugbotContext, BugbotPrContext } from "./types";

type LoadedSource =
  | { readonly kind: "issue"; readonly value: BugbotComment[]; readonly coverage: BugbotSourceCoverage }
  | { readonly kind: "comments"; readonly value: PullRequestReviewComment[]; readonly coverage: BugbotSourceCoverage }
  | { readonly kind: "reviews"; readonly value: PullRequestReviewSummary[]; readonly coverage: BugbotSourceCoverage }
  | { readonly kind: "threads"; readonly value: Readonly<Record<string, import("../../../../ports/pull_request_review_comment_ports").PullRequestReviewThreadState>>; readonly coverage: BugbotSourceCoverage }
  | { readonly kind: "diff"; readonly value: import("../../../../ports/bugbot_pull_request_read_ports").PullRequestReviewDiffSnapshot; readonly coverage: BugbotSourceCoverage };

export interface BugbotContextPreflight {
  readonly canonicalPullRequest: BugbotPullRequestIdentity | null;
  readonly selectionReason: 'event' | 'exact-head' | 'none';
  readonly selectionCoverage: BugbotSourceCoverage;
}

/** Resolves and validates the provider-owned PR identity without loading review context. */
export async function preflightBugbotContext(
  request: BugbotContextRequest,
  ports: BoundBugbotContextReadPorts,
): Promise<BugbotContextPreflight> {
  const selection = await selectCanonicalPullRequest(request, ports);
  const canonicalPullRequest = requireUsableSelection(request, selection);
  return {
    canonicalPullRequest,
    selectionReason: selection.kind === 'canonical' ? selection.reason : 'none',
    selectionCoverage: completeBugbotSourceCoverage(
      'selection',
      selection.kind === 'canonical' ? 1 : selection.kind === 'ambiguous' ? 2 : 0,
      selectionPageCount(request),
    ),
  };
}

export async function loadBugbotContext(
  request: BugbotContextRequest,
  ports: BoundBugbotContextReadPorts,
  resolvedPreflight?: BugbotContextPreflight,
  reviewSource?: BugbotReviewSourcePort,
  pinLiveBase = false,
): Promise<BugbotContext> {
  const preflight = resolvedPreflight ?? await preflightBugbotContext(request, ports);
  const { selectionCoverage, selectionReason } = preflight;
  let canonicalPullRequest = preflight.canonicalPullRequest;
  let framedCoverage: BugbotSourceCoverage | undefined;
  const tasks: Array<() => Promise<LoadedSource>> = [];
  if (request.target.issueNumber !== undefined) {
    tasks.push(async () => {
      const result = await ports.listIssueComments(request.target.issueNumber as number);
      return { kind: "issue", value: [...result.value], coverage: result.coverage };
    });
  }
  if (canonicalPullRequest) {
    const { number: selectedNumber, headSha } = canonicalPullRequest;
    tasks.push(
      async () => {
        const result = await ports.listPullRequestReviewComments(selectedNumber);
        return { kind: "comments", value: [...result.value], coverage: result.coverage };
      },
      async () => {
        const result = await ports.listPullRequestReviews(selectedNumber);
        return { kind: "reviews", value: [...result.value], coverage: result.coverage };
      },
      async () => {
        const result = await ports.listPullRequestReviewThreadStates(selectedNumber);
        return { kind: "threads", value: result.value, coverage: result.coverage };
      },
      async () => {
        const result = await ports.getReviewDiffSnapshot(selectedNumber, headSha);
        return { kind: "diff", value: result.value, coverage: result.coverage };
      },
    );
  }
  const loaded = await runWithConcurrencyLimit(tasks, 2);
  const issueComments = sourceValue(loaded, "issue", [] as BugbotComment[]);
  const pullRequestComments = sourceValue(loaded, "comments", [] as PullRequestReviewComment[]);
  const pullRequestReviews = sourceValue(loaded, "reviews", [] as PullRequestReviewSummary[]);
  const reviewThreadStates = sourceValue(loaded, "threads", {});
  const diff = sourceValue(loaded, "diff", undefined);
  const pullRequestCommentsByNumber = canonicalPullRequest
    ? new Map([[canonicalPullRequest.number, pullRequestComments]])
    : new Map<number, PullRequestReviewComment[]>();
  const reviewThreadStatesByPullRequest = canonicalPullRequest
    ? new Map([[canonicalPullRequest.number, reviewThreadStates]])
    : new Map();
  const parsedComments = parseBugbotFindingComments(
    issueComments,
    pullRequestCommentsByNumber,
    request.trustedAuthorLogin,
    reviewThreadStatesByPullRequest,
  );
  const parsedReviews = parseBugbotReviewSummaryFindings(
    pullRequestReviews,
    canonicalPullRequest?.number ?? 0,
    request.trustedAuthorLogin,
  );
  for (const [findingId, destinations] of Object.entries(parsedReviews.existingByFindingId)) {
    parsedComments.existingByFindingId[findingId] = {
      ...(parsedComments.existingByFindingId[findingId] ?? {}),
      ...destinations,
    };
  }
  const previousFindings = collectPreviousBugbotFindings(
    parsedComments.issueComments,
    parsedComments.existingByFindingId,
    parsedComments.prFindingIdToBody,
    parsedReviews.findingIdToBody,
  );
  const previousContext = buildPreviousFindingsContext(previousFindings);
  let prContext = canonicalPullRequest && diff ? toPrContext(canonicalPullRequest, diff) : null;
  let framedSource: BugbotFramedReviewSource | undefined;
  let requiresFramedSource = false;
  let diffPlan: ReturnType<typeof buildReviewDiffPlan>;
  try {
    diffPlan = buildReviewDiffPlan(prContext, request.ignorePatterns);
  } catch (error) {
    if (error instanceof BugbotDiffPlanLimitError && error.reason === 'limit') {
      requiresFramedSource = true;
      diffPlan = { partitions: [], retained: 0, ignored: 0, fragments: 0 };
    } else if (error instanceof BugbotDiffPlanLimitError) {
      throw new BugbotReviewCompletenessError('source');
    } else {
      throw error;
    }
  }
  let conversationContext = buildReviewConversationContext(
    issueComments,
    pullRequestCommentsByNumber,
    request.trustedAuthorLogin,
  );
  // Only review callers with the read-only source capability can use its bounded traffic/receipt protocol.
  // Intent, dismiss and autofix callers keep their existing truthful bounded context without acquiring it.
  const completeConversation = Boolean(reviewSource && canonicalPullRequest && (conversationContext.omitted || conversationContext.truncated));
  if (requiresFramedSource || completeConversation) {
    if (!reviewSource || !ports.getSourceBoundPullRequest || !canonicalPullRequest || !diff) throw new BugbotReviewCompletenessError('capability');
    const current = await ports.getSourceBoundPullRequest(canonicalPullRequest.number);
    if (!sameBugbotFramedPullRequest(canonicalPullRequest, current)) throw new BugbotReviewCompletenessError('identity');
    canonicalPullRequest = current;
    const pinnedRead = await ports.getReviewDiffSnapshot(current.number, current.headSha);
    framedCoverage = pinnedRead.coverage;
    framedSource = await reviewSource.readCompleteSource(current, pinnedRead.value,
      pinnedRead.coverage.status === 'complete', request.ignorePatterns);
    if (!bugbotFramedSourceMatchesPullRequest(framedSource, canonicalPullRequest)) throw new BugbotReviewCompletenessError('identity');
    prContext = toPrContext(canonicalPullRequest, projectBugbotFramedSnapshot(framedSource));
    const retained = framedSource.changes.filter(change => !fileMatchesIgnorePatterns(change.filename, request.ignorePatterns)).length;
    diffPlan = { partitions: [], retained, ignored: framedSource.changes.length - retained, fragments: 0 };
  }
  if (completeConversation) conversationContext = buildReviewConversationContext(issueComments,
    pullRequestCommentsByNumber, request.trustedAuthorLogin, true);
  // Framed source acquisition already supplies this proof. Ordinary receipt
  // reviews acquire it once here, before any detector or verifier is started.
  if (pinLiveBase && canonicalPullRequest && !canonicalPullRequest.baseRefSha) {
    if (!ports.getSourceBoundPullRequest) throw new BugbotReviewCompletenessError('capability');
    const current = await ports.getSourceBoundPullRequest(canonicalPullRequest.number);
    if (!sameBugbotFramedPullRequest(canonicalPullRequest, current) || !current.baseRefSha) {
      throw new BugbotReviewCompletenessError('identity');
    }
    canonicalPullRequest = current;
  }
  const repositoryRules = await ports.loadRules(
    prContext?.prFiles
      .map((file) => file.filename)
      .filter((file) => !fileMatchesIgnorePatterns(file, request.ignorePatterns)) ?? [],
    canonicalPullRequest?.headSha,
  );
  const ruleSet = buildBugbotReviewRuleSet(request.organizationRules, repositoryRules);
  const coverage = summarizeBugbotCoverage([
    selectionCoverage,
    ...loaded.map((source) => source.kind === "diff"
      ? {
          ...source.coverage,
          ...(framedCoverage ? { ...framedCoverage, pagesFetched: framedCoverage.pagesFetched + source.coverage.pagesFetched,
            itemsFetched: framedCoverage.itemsFetched + source.coverage.itemsFetched } : {}),
          itemsRetained: diffPlan.retained,
        }
      : source.coverage),
    {
      ...completeBugbotSourceCoverage("previous-findings", previousContext.selected.length),
      status: previousContext.omitted > 0 ? "partial" : "complete",
      omittedItems: previousContext.omitted,
      limitReached: previousContext.omitted > 0,
    },
    {
      ...completeBugbotSourceCoverage("human-conversation", conversationContext.retained),
      status: conversationContext.omitted > 0 || conversationContext.truncated > 0 ? "partial" : "complete",
      itemsFetched: conversationContext.retained + conversationContext.omitted,
      omittedItems: conversationContext.omitted,
      truncatedItems: conversationContext.truncated,
      ...(conversationContext.truncatedItemIds ? { truncatedItemIds: conversationContext.truncatedItemIds } : {}),
      limitReached: conversationContext.omitted > 0 || conversationContext.truncated > 0,
    },
    {
      ...completeBugbotSourceCoverage("rules", ruleSet.rules.length, ruleSet.rules.length > 0 ? 1 : 0),
      status: ruleSet.omitted > 0 ? "partial" : "complete",
      omittedItems: ruleSet.omitted,
      limitReached: ruleSet.omitted > 0,
    },
  ]);
  logDebugInfo(
    `LoadBugbotContext: selection=${selectionReason}, coverage=${coverage.status}, existing findings=${Object.keys(parsedComments.existingByFindingId).length}, retained previous findings=${previousContext.selected.length}, diff files=${prContext?.changes?.length ?? 0}, diff partitions=${diffPlan.partitions.length}.`,
  );
  const commentsByIdentity = new Map(pullRequestComments.map(comment => [comment.identity, comment]));
  return {
    ...(framedSource ? { reviewFramedSource: framedSource } : {}),
    existingByFindingId: parsedComments.existingByFindingId,
    issueComments: parsedComments.issueComments,
    canonicalPullRequest,
    selectionReason,
    coverage,
    eligibleResolutionIds: new Set(previousContext.selected.map((finding) => finding.id)),
    previousFindingsBlock: previousContext.block,
    reviewDiffPartitions: diffPlan.partitions,
    reviewDiffFragmentCount: diffPlan.fragments,
    reviewDiffFileCount: diffPlan.retained,
    reviewDiffIgnoredFileCount: diffPlan.ignored,
    reviewConversationBlock: conversationContext.block,
    prContext,
    unresolvedFindingsWithBody: previousContext.selected.map((finding) => {
      const identity = parsedComments.existingByFindingId[finding.id]?.pullRequest?.commentIdentity;
      const comment = identity ? commentsByIdentity.get(identity) : undefined;
      return {
        id: finding.id,
        fullBody: finding.fullBody,
        ...(comment?.path && comment.line ? { anchor: { path: comment.path, line: comment.line } } : {}),
      };
    }),
    reviewRulesBlock: ruleSet.promptBlock,
    reviewRuleSources: [...ruleSet.sources],
    omittedReviewRules: ruleSet.omitted,
  };
}

async function selectCanonicalPullRequest(
  request: BugbotContextRequest,
  ports: BoundBugbotContextReadPorts,
): Promise<BugbotCanonicalPullRequestSelection> {
  const policy = request.target.pullRequestSelection;
  if (policy.kind === 'event') {
    if (policy.number === undefined) return { kind: 'none' };
    const candidate = await ports.getPullRequest(policy.number);
    return selectCanonicalBugbotPullRequest(request.target, [candidate], "event");
  }
  if (!request.target.headRef) return { kind: "none" };
  const candidates = await ports.findOpenPullRequestsByExactHead(
    request.target.headOwner,
    request.target.headRef,
  );
  return selectCanonicalBugbotPullRequest(request.target, candidates, "exact-head");
}

function requireUsableSelection(
  request: BugbotContextRequest,
  selection: BugbotCanonicalPullRequestSelection,
): BugbotPullRequestIdentity | null {
  if (selection.kind === "canonical") return selection.pullRequest;
  if (selection.kind === "ambiguous") {
    throw new ApplicationError(
      "provider.conflict",
      `Two open pull requests match ${request.target.headOwner}:${request.target.headRef}; review was not started.`,
    );
  }
  if (selection.kind === "stale") {
    throw new ApplicationError("workflow.stale", `${selection.reason} Review was not started.`);
  }
  const policy = request.target.pullRequestSelection;
  if (policy.kind === 'event' || policy.required) {
    throw new ApplicationError("workflow.stale", "No verified pull request matches the review target.");
  }
  return null;
}

function selectionPageCount(request: BugbotContextRequest): number {
  const policy = request.target.pullRequestSelection;
  return policy.kind === 'event'
    ? Number(policy.number !== undefined)
    : Number(Boolean(request.target.headRef));
}

function sourceValue(
  sources: readonly LoadedSource[],
  kind: "issue",
  fallback: BugbotComment[],
): BugbotComment[];
function sourceValue(
  sources: readonly LoadedSource[],
  kind: "comments",
  fallback: PullRequestReviewComment[],
): PullRequestReviewComment[];
function sourceValue(
  sources: readonly LoadedSource[],
  kind: "reviews",
  fallback: PullRequestReviewSummary[],
): PullRequestReviewSummary[];
function sourceValue(
  sources: readonly LoadedSource[],
  kind: "threads",
  fallback: Readonly<Record<string, import("../../../../ports/pull_request_review_comment_ports").PullRequestReviewThreadState>>,
): Readonly<Record<string, import("../../../../ports/pull_request_review_comment_ports").PullRequestReviewThreadState>>;
function sourceValue(
  sources: readonly LoadedSource[],
  kind: "diff",
  fallback: undefined,
): import("../../../../ports/bugbot_pull_request_read_ports").PullRequestReviewDiffSnapshot | undefined;
function sourceValue(
  sources: readonly LoadedSource[],
  kind: LoadedSource["kind"],
  fallback: unknown,
): unknown {
  return sources.find((source) => source.kind === kind)?.value ?? fallback;
}

function toPrContext(
  identity: BugbotPullRequestIdentity,
  snapshot: import("../../../../ports/bugbot_pull_request_read_ports").PullRequestReviewDiffSnapshot,
): BugbotPrContext {
  return {
    prHeadSha: identity.headSha,
    prFiles: snapshot.changes.map(({ filename, status }) => ({ filename, status })),
    pathToFirstDiffLine: Object.fromEntries(
      snapshot.filesWithFirstDiffLine.map(({ path, firstLine }) => [path, firstLine]),
    ),
    pathToDiffLocations: Object.fromEntries(
      snapshot.filesWithDiffLocations.map(({ path, locations }) => [path, locations]),
    ),
    changes: snapshot.changes,
  };
}

export type { BugbotContextRequest, LoadBugbotContextOptions } from "./bugbot_context_request";
