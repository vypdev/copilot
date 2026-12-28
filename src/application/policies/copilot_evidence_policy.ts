import { BUGBOT_VERIFICATION_RECEIPT_MARKER, type BugbotVerificationPublication } from '../../domain/bugbot/verification_receipt';
import { renderBugbotApprovalReceipt, type BugbotNativeAttempt } from './bugbot_verification_receipt_policy';
import { BUGBOT_ACTIONABLE_REVIEW_MARKER, buildBugbotActionableReviewMarker } from './bugbot_actionable_review_marker_policy';
import { getResultPayload, type Result } from '../../data/model/result';
import type { CopilotEvidence } from '../ports/copilot_evidence_ports';
import { projectBugbotResultTelemetry, type BugbotTelemetryProjection } from './bugbot_telemetry_projection_policy';
import { hasContradictoryBugbotNoFindingsOutcome, projectBugbotResultFindingStates } from './bugbot_result_finding_state_projection_policy';
import { countActionableBugbotFindings } from '../../domain/bugbot/review_state';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { sanitizeAgentMarkdown } from './github_comment_publication_policy';
import {
    resolveStaticActionSummaryCatalog,
    type ActionSummaryMessageCatalog,
} from './action_summary_message_catalog';

export interface CopilotEvidenceContext {
    readonly eventName: string;
    readonly headSha?: string;
    readonly summary: string;
    readonly results: readonly Result[];
    readonly failOnUnresolvedFindings?: boolean;
    readonly locale?: string;
    readonly catalog?: ActionSummaryMessageCatalog;
    readonly bugbotNativeAttempt?: BugbotNativeAttempt;
}

/** Creates a stable native Check Run projection without performing GitHub I/O. */
export function buildCopilotEvidence(context: CopilotEvidenceContext): CopilotEvidence | undefined {
    const telemetryProjection = projectBugbotResultTelemetry(context.results);
    const bugbotTelemetry = telemetryProjection.status === 'valid' ? telemetryProjection.telemetry : undefined;
    const isCommentReview = ['issue_comment', 'pull_request_review_comment'].includes(context.eventName)
        && bugbotTelemetry !== undefined;
    // Conversation payloads omit the PR head; thread payloads can precede an
    // autofix commit. Only canonical owned review telemetry supplies that SHA.
    const headSha = isCommentReview
        ? canonicalGitObjectId(bugbotTelemetry.headSha)
        : context.headSha?.trim();
    if (!headSha) return undefined;
    const isReviewEvent = context.eventName.startsWith('pull_request') || isCommentReview;
    if (!isEligibleEvidenceSource(isReviewEvent, bugbotTelemetry, headSha)) return undefined;
    const failures = context.results.filter(result => !result.success && result.executed).length;
    const findingStateProjection = projectBugbotResultFindingStates(context.results);
    const findingStates = findingStateProjection.status === 'valid' ? findingStateProjection.counts : undefined;
    const hasActionableFindings = findingStates ? countActionableBugbotFindings(findingStates) > 0 : false;
    const hasUnknownFindings = findingStateProjection.status === 'invalid' || (findingStates?.unknown ?? 0) > 0
        || hasContradictoryBugbotNoFindingsOutcome(telemetryProjection, findingStateProjection);
    const conclusion = resolveEvidenceConclusion({
        failureCount: failures,
        hasUnknownFindings,
        hasActionableFindings,
        failOnUnresolvedFindings: context.failOnUnresolvedFindings === true,
        hasResults: context.results.length > 0,
        bugbotTelemetry,
    });
    const catalog = context.catalog ?? resolveStaticActionSummaryCatalog(context.locale ?? 'en-US');
    const receipts = context.results.flatMap(result => {
        const publication = getResultPayload(result.payload)?.bugbotVerificationPublication as BugbotVerificationPublication | undefined;
        return publication ? [publication] : [];
    });
    const verifiedOutcome = bugbotTelemetry?.outcome === 'completed' || bugbotTelemetry?.outcome === 'no-findings';
    const receipt = isReviewEvent && verifiedOutcome && !hasUnknownFindings && failures === 0 && receipts.length === 1
        ? renderBugbotApprovalReceipt(receipts[0], context.bugbotNativeAttempt, headSha) : undefined;
    const actionableMarker = isReviewEvent && conclusion === 'failure' && failures === 0 && !hasUnknownFindings
        && hasActionableFindings && context.failOnUnresolvedFindings === true && bugbotTelemetry?.outcome === 'completed'
        && findingStates && context.bugbotNativeAttempt
        ? buildBugbotActionableReviewMarker(context.bugbotNativeAttempt, headSha,
            countActionableBugbotFindings(findingStates)) : undefined;
    const safeSummary = context.summary.split(BUGBOT_VERIFICATION_RECEIPT_MARKER).join('copilot-bugbot-verification')
        .split(BUGBOT_ACTIONABLE_REVIEW_MARKER).join('copilot-bugbot-actionable-review');
    return {
        name: resolveEvidenceName(context.eventName, isReviewEvent),
        headSha,
        conclusion,
        title: safeEvidenceTitle(resolveEvidenceTitle(
            conclusion,
            failures,
            hasActionableFindings,
            hasUnknownFindings,
            bugbotTelemetry,
            catalog,
        )),
        summary: safeSummary.slice(0, 20_000) + (receipt ? '\n\n' + receipt : '')
            + (actionableMarker ? '\n\n' + actionableMarker : ''),
        ...(receipt && context.bugbotNativeAttempt ? { verification: {
            runId: context.bugbotNativeAttempt.runId,
            attempt: context.bugbotNativeAttempt.attempt,
            receipt,
        } } : {}),
    };
}

function isEligibleEvidenceSource(
    isReviewEvent: boolean,
    telemetry: BugbotTelemetryProjection | undefined,
    headSha: string,
): boolean {
    if (!isReviewEvent) return true;
    if (!telemetry?.headSha) return false;
    if (telemetry.outcome === 'dry-run') return false;
    return telemetry.headSha.toLowerCase() === headSha.toLowerCase();
}

interface EvidenceConclusionInput {
    readonly failureCount: number;
    readonly hasUnknownFindings: boolean;
    readonly hasActionableFindings: boolean;
    readonly failOnUnresolvedFindings: boolean;
    readonly hasResults: boolean;
    readonly bugbotTelemetry?: BugbotTelemetryProjection;
}

function resolveEvidenceConclusion(input: EvidenceConclusionInput): CopilotEvidence['conclusion'] {
    if (isFailedEvidence(input)) return 'failure';
    if (!input.hasResults) return 'neutral';
    if (input.hasActionableFindings) return 'neutral';
    if (incompleteReviewTitle(input.bugbotTelemetry)) return 'neutral';
    return 'success';
}

function isFailedEvidence(input: EvidenceConclusionInput): boolean {
    if (input.failureCount > 0) return true;
    if (input.hasUnknownFindings) return true;
    if (input.bugbotTelemetry?.outcome === 'failed') return true;
    return input.hasActionableFindings && input.failOnUnresolvedFindings;
}

function resolveEvidenceName(eventName: string, isReviewEvent: boolean): CopilotEvidence['name'] {
    if (isReviewEvent) return 'Copilot / Review';
    if (['issues', 'issue_comment', 'pull_request_review_comment'].includes(eventName)) return 'Copilot / Plan';
    return 'Copilot / Verification';
}

function resolveEvidenceTitle(
    conclusion: CopilotEvidence['conclusion'],
    failureCount: number,
    hasActionableFindings: boolean,
    hasUnknownFindings: boolean,
    telemetry: BugbotTelemetryProjection | undefined,
    catalog: ActionSummaryMessageCatalog,
): string {
    if (hasActionableFindings && !hasUnknownFindings && failureCount === 0) return catalog.message('summary.evidenceActionableFindings');
    if (conclusion === 'failure') return catalog.message('summary.evidenceActionableFailures');
    const incompleteTitle = incompleteReviewTitle(telemetry, catalog);
    if (incompleteTitle) return incompleteTitle;
    if (conclusion === 'neutral') return catalog.message('summary.evidenceNoActionableResult');
    return catalog.message('summary.evidenceCompleted');
}

function incompleteReviewTitle(
    telemetry: BugbotTelemetryProjection | undefined,
    catalog: ActionSummaryMessageCatalog = resolveStaticActionSummaryCatalog('en-US'),
): string | undefined {
    switch (telemetry?.outcome) {
        case 'partial': return catalog.message('summary.evidencePartialCoverage');
        case 'superseded': return catalog.message('summary.evidenceSuperseded');
        case 'skipped': return catalog.message('summary.evidenceSkipped');
        default: return undefined;
    }
}

function safeEvidenceTitle(value: string): string {
    return sanitizeAgentMarkdown(value, 255)
        .replace(/[\r\n]+/gu, ' ')
        .trim()
        .slice(0, 255)
        || 'Copilot result';
}
