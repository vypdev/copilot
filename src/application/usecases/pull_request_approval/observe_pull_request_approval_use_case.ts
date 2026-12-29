import { ApplicationError } from '../../errors/application_error';
import { approvalDiagnosticError, approvalEvidenceError } from '../../errors/approval_evidence_error';
import { decidePullRequestApproval, type ApprovalDecision, type ApprovalEvidence } from '../../../domain/pull_request_approval';
import { parsePullRequestApprovalPolicy, type PullRequestApprovalPolicy } from '../../../domain/pull_request_approval_policy';
import type { ApprovalObservationTarget, PullRequestApprovalPort } from '../../ports/pull_request_approval_ports';

export interface ApprovalObservationResult {
    readonly failure?: ApplicationError;
    readonly decision: ApprovalDecision;
    readonly headSha?: string;
    readonly evidence?: ApprovalEvidence;
    readonly mode?: 'off' | 'recommend' | 'guarded';
    readonly reviewId?: number;
    readonly publication: 'not-applicable' | 'published' | 'failed';
}

/** Read-first replay and exact-revision guard around the non-atomic GitHub review API. */
export class ObservePullRequestApprovalUseCase {
    constructor(private readonly port: PullRequestApprovalPort) {}

    async execute(target: ApprovalObservationTarget): Promise<ApprovalObservationResult> {
        let policy;
        let rawPolicy: string | undefined;
        try {
            rawPolicy = await this.port.readPolicy(target);
        } catch (cause) {
            return {
                failure: evidenceFailure(cause, 'policy'),
                decision: { status: 'blocked', code: 'policy-unavailable', detail: 'The installed PR approval policy could not be read from GitHub. Verify the runtime PAT can read Actions Variables, then rerun the observer. Existing PRs and reviews are unchanged.' },
                publication: 'not-applicable',
            };
        }
        try {
            policy = parsePullRequestApprovalPolicy(rawPolicy);
        } catch {
            return {
                decision: { status: 'blocked', code: 'invalid-policy', detail: 'The installed PR approval policy is invalid; run copilot doctor.' },
                publication: 'not-applicable',
            };
        }
        if (policy.mode === 'off') {
            return { decision: { status: 'off', code: 'disabled', detail: 'Automatic approval is disabled.' }, mode: 'off', publication: 'not-applicable' };
        }
        let initial: ApprovalEvidence;
        try {
            initial = await this.port.loadEvidence(target);
        } catch (cause) {
            return {
                failure: evidenceFailure(cause),
                decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'GitHub approval evidence could not be read; rerun this observer.' },
                publication: 'not-applicable',
            };
        }
        if (initial.repositoryId !== target.repositoryId || initial.pullNumber !== target.pullNumber) {
            return { decision: { status: 'blocked', code: 'target-mismatch', detail: 'The resolved PR does not match the bound repository and number.' }, publication: 'not-applicable' };
        }
        let failure = initial.diagnostics?.[0] ? approvalDiagnosticError(initial.diagnostics[0]) : undefined;
        let decision: ApprovalDecision = failure
            ? { status: 'blocked', code: 'evidence-unavailable', detail: 'Approval evidence is unavailable; inspect the causal diagnostic in the observer Job Summary.' }
            : decidePullRequestApproval(policy, initial);
        let reviewId: number | undefined;
        let presentationEvidence = initial;
        let skipPublication = false;
        if (policy.mode === 'guarded' && !failure
            && (decision.status === 'blocked' || decision.status === 'recommend')) {
            const compensation = await this.compensateUnsafeApproval(target, initial, rawPolicy, policy);
            if (compensation) {
                decision = compensation.decision;
                presentationEvidence = compensation.evidence;
                reviewId = compensation.reviewId;
                failure = compensation.failure ?? failure;
                skipPublication = compensation.skipPublication ?? false;
            }
        }
        if (decision.status === 'eligible') {
            let current: ApprovalEvidence | undefined;
            let currentPolicy: string | undefined;
            let readOperation: 'evidence' | 'policy' = 'evidence';
            try {
                current = await this.port.loadEvidence(target);
                readOperation = 'policy';
                currentPolicy = await this.port.readPolicy(target);
            } catch (cause) {
                failure = evidenceFailure(cause, readOperation);
                current = undefined;
                decision = { status: 'blocked', code: 'pre-submit-unavailable', detail: 'Current approval evidence could not be reread before submission.' };
            }
            if (current?.diagnostics?.length) {
                failure = approvalDiagnosticError(current.diagnostics[0]);
                current = undefined;
                decision = { status: 'blocked', code: 'pre-submit-unavailable', detail: 'Current evidence is unavailable; inspect the observer diagnostic.' };
            }
            if (current) presentationEvidence = current;
            if (current && currentPolicy !== rawPolicy) {
                decision = { status: 'pending', code: 'superseded', detail: 'The approval policy changed before submission; recheck the current head.' };
            } else if (current && (current.headSha !== initial.headSha || current.baseSha !== initial.baseSha)) {
                decision = { status: 'pending', code: 'superseded', detail: 'The PR head or base changed before submission; recheck the current revision.' };
            } else if (current && !sameRevisionAndEvidence(initial, current)) {
                const currentDecision = decidePullRequestApproval(policy, current);
                decision = currentDecision.status === 'eligible' || currentDecision.status === 'already-approved'
                    ? { status: 'pending', code: 'superseded', detail: 'PR revision, policy, or approval evidence changed before submission; recheck the current head.' }
                    : currentDecision;
                if (policy.mode === 'guarded' && (currentDecision.status === 'blocked' || currentDecision.status === 'recommend')) {
                    const compensation = await this.compensateUnsafeApproval(target, current, rawPolicy, policy);
                    if (compensation) {
                        decision = compensation.decision;
                        presentationEvidence = compensation.evidence;
                        reviewId = compensation.reviewId;
                        failure = compensation.failure ?? failure;
                        skipPublication = compensation.skipPublication ?? false;
                    } else if (latestBotReview(current)?.state === 'APPROVED') {
                        decision = compensationSuperseded();
                        skipPublication = true;
                    }
                }
            } else if (current) {
                decision = decidePullRequestApproval(policy, current);
                if (decision.status === 'eligible') {
                    try {
                        const posted = await this.port.submitApproval(target, current.headSha, approvalReviewBody(current.headSha));
                        reviewId = posted.id;
                    } catch {
                        // A transport error can occur after GitHub accepted the review. Never retry the POST blind.
                    }
                    try {
                        const readback = await this.port.loadEvidence(target);
                        presentationEvidence = readback;
                        const botReviews = readback.reviews.filter(review => review.userId === current.botUserId)
                            .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt) || right.id - left.id);
                        const observed = botReviews.find(review => review.state === 'APPROVED' && review.commitId === current.headSha);
                        const readbackDecision = decidePullRequestApproval(policy, readback);
                        if (readback.diagnostics?.length || !readback.reviewHistoryComplete) {
                            const diagnostic = readback.diagnostics?.[0];
                            failure = diagnostic ? approvalDiagnosticError(diagnostic)
                                : approvalEvidenceError('reviews', 'page-limit');
                            const currentHeadApproval = readback.repositoryId === target.repositoryId
                                && readback.pullNumber === target.pullNumber && readback.headSha === current.headSha
                                && readback.baseSha === current.baseSha && readback.botUserId === current.botUserId
                                && latestBotReview(readback)?.state === 'APPROVED';
                            const compensation = currentHeadApproval
                                ? await this.compensateUnsafeApproval(target, readback, rawPolicy, policy) : undefined;
                            decision = compensation?.decision ?? (currentHeadApproval ? compensationEvidenceUnavailable()
                                : { status: 'pending', code: 'publication-unknown',
                                    detail: 'GitHub may have accepted the review; its final evidence is unavailable. Inspect the observer diagnostic before rechecking.' });
                            presentationEvidence = compensation?.evidence ?? readback;
                            if (compensation) reviewId = compensation.reviewId;
                            skipPublication = true;
                        } else if (observed && observed.userId === current.botUserId
                            && observed.state === 'APPROVED' && observed.commitId === current.headSha
                            && !botReviews.some(review => review.state === 'DISMISSED' && review.commitId === current.headSha)
                            && readback.headSha === current.headSha && readback.baseSha === current.baseSha
                            && readbackDecision.status === 'already-approved') {
                            reviewId = observed.id;
                            decision = { status: 'already-approved', code: 'approved', detail: 'The bot approved this revision; GitHub still applies the configured branch rules.' };
                        } else if (observed && readback.headSha === current.headSha && readback.baseSha === current.baseSha
                            && readbackDecision.status !== 'already-approved') {
                            if (readbackDecision.status === 'pending') {
                                decision = readbackDecision;
                            } else if (!readback.rulesReadable || !readback.dismissesStaleReviews
                                || !readback.humanReviewRequired
                                || !readback.guardedWorkflowRequired
                                || !readback.guardedWorkflowPinnedToTrustedSource) {
                                decision = compensationSuperseded();
                                presentationEvidence = readback;
                                skipPublication = true;
                            } else {
                                const compensation = await this.compensateUnsafeApproval(target, readback, rawPolicy, policy);
                                const latestState = latestBotReview(readback)?.state;
                                decision = compensation?.decision ?? (latestState === 'CHANGES_REQUESTED' || latestState === 'DISMISSED'
                                    ? readbackDecision : compensationUnknown());
                                presentationEvidence = compensation?.evidence ?? readback;
                                reviewId = compensation?.reviewId;
                                failure = compensation?.failure ?? failure;
                                skipPublication = compensation?.skipPublication ?? false;
                            }
                        } else {
                            decision = { status: 'pending', code: 'publication-unknown', detail: 'GitHub may have accepted the review; rerun to read it before any new submission.' };
                        }
                    } catch (cause) {
                        failure = evidenceFailure(cause);
                        decision = { status: 'pending', code: 'publication-unknown', detail: 'GitHub may have accepted the review; rerun to read it before any new submission.' };
                    }
                }
            }
        }
        if (skipPublication) {
            return { decision, ...(failure ? { failure } : {}), headSha: presentationEvidence.headSha,
                evidence: presentationEvidence, mode: policy.mode, publication: 'not-applicable' };
        }
        try {
            // The adapter guards the current head again before editing the single card.
            await this.port.publishAssessment(target, presentationEvidence, decision, reviewId);
            return { decision, ...(failure ? { failure } : {}), headSha: presentationEvidence.headSha, evidence: presentationEvidence, mode: policy.mode,
                ...(reviewId ? { reviewId } : {}), publication: 'published' };
        } catch {
            return { decision, ...(failure ? { failure } : {}), headSha: presentationEvidence.headSha, evidence: presentationEvidence, mode: policy.mode,
                ...(reviewId ? { reviewId } : {}), publication: 'failed' };
        }
    }

    private async compensateUnsafeApproval(target: ApprovalObservationTarget, evidence: ApprovalEvidence,
        expectedPolicy: string | undefined, policy: PullRequestApprovalPolicy): Promise<{
        decision: ApprovalDecision; evidence: ApprovalEvidence; reviewId?: number; failure?: ApplicationError;
        skipPublication?: boolean;
    } | undefined> {
        if (!evidence.reviewHistoryComplete || latestBotReview(evidence)?.state !== 'APPROVED'
            || !evidence.rulesReadable || !evidence.dismissesStaleReviews
            || !evidence.humanReviewRequired
            || !evidence.guardedWorkflowRequired
            || !evidence.guardedWorkflowPinnedToTrustedSource) return undefined;
        let currentPolicy: string | undefined;
        try {
            currentPolicy = await this.port.readPolicy(target);
        } catch (cause) {
            return { decision: compensationPolicyUnavailable(), evidence,
                failure: evidenceFailure(cause, 'policy'), skipPublication: true };
        }
        if (currentPolicy !== expectedPolicy) {
            return { decision: compensationPolicyChanged(), evidence, skipPublication: true };
        }
        let current: ApprovalEvidence;
        try {
            current = await this.port.loadEvidence(target);
        } catch (cause) {
            return { decision: compensationEvidenceUnavailable(), evidence,
                failure: evidenceFailure(cause), skipPublication: true };
        }
        if (current.diagnostics?.length) {
            return { decision: compensationEvidenceUnavailable(), evidence: current,
                failure: approvalDiagnosticError(current.diagnostics[0]), skipPublication: true };
        }
        if (!current.reviewHistoryComplete) {
            return { decision: compensationEvidenceUnavailable(), evidence: current,
                failure: approvalEvidenceError('reviews', 'page-limit'), skipPublication: true };
        }
        if (current.repositoryId !== target.repositoryId || current.pullNumber !== target.pullNumber
            || current.repositoryId !== evidence.repositoryId || current.pullNumber !== evidence.pullNumber
            || current.headSha !== evidence.headSha || current.baseSha !== evidence.baseSha
            || current.baseRef !== evidence.baseRef || current.botUserId !== evidence.botUserId
            || !current.rulesReadable || !current.dismissesStaleReviews
            || !current.humanReviewRequired
            || !current.guardedWorkflowRequired
            || !current.guardedWorkflowPinnedToTrustedSource
            || latestBotReview(current)?.state !== 'APPROVED'
            || !['blocked', 'recommend'].includes(decidePullRequestApproval(policy, current).status)) {
            return { decision: compensationSuperseded(), evidence: current, skipPublication: true };
        }
        // The evidence read can itself cross a policy update. The native review POST must
        // use the same guarded policy that authorized the compensation decision.
        try {
            currentPolicy = await this.port.readPolicy(target);
        } catch (cause) {
            return { decision: compensationPolicyUnavailable(), evidence: current,
                failure: evidenceFailure(cause, 'policy'), skipPublication: true };
        }
        if (currentPolicy !== expectedPolicy) {
            return { decision: compensationPolicyChanged(), evidence: current, skipPublication: true };
        }
        try {
            await this.port.requestChanges(target, current.headSha, compensationReviewBody(current.headSha));
        } catch {
            // GitHub may have accepted the review before the transport failed. Read before any retry.
        }
        try {
            const readback = await this.port.loadEvidence(target);
            const latest = latestBotReview(readback);
            if (readback.repositoryId === current.repositoryId && readback.pullNumber === current.pullNumber
                && readback.botUserId === current.botUserId && readback.baseRef === current.baseRef
                && readback.headSha === current.headSha && readback.baseSha === current.baseSha
                && readback.rulesReadable && readback.dismissesStaleReviews
                && readback.humanReviewRequired
                && readback.guardedWorkflowRequired && readback.guardedWorkflowPinnedToTrustedSource
                && readback.reviewHistoryComplete && latest?.state === 'CHANGES_REQUESTED') {
                return { decision: { status: 'blocked', code: 'approval-compensated',
                    detail: 'The bot requested changes on this revision after its earlier approval became ineligible.' },
                    evidence: readback, reviewId: latest.id };
            }
            return { decision: compensationUnknown(), evidence: readback };
        } catch (cause) {
            return { decision: compensationUnknown(), evidence, failure: evidenceFailure(cause) };
        }
    }
}

function latestBotReview(evidence: ApprovalEvidence) {
    return evidence.reviews.filter(review => review.userId === evidence.botUserId && review.commitId === evidence.headSha)
        .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt) || right.id - left.id)[0];
}

function compensationUnknown(): ApprovalDecision {
    return { status: 'pending', code: 'compensation-unknown',
        detail: 'An earlier bot approval may remain active; the change request is not yet confirmed. Inspect native reviews and rerun the observer.' };
}

function compensationPolicyChanged(): ApprovalDecision {
    return { status: 'pending', code: 'compensation-policy-changed',
        detail: 'The approval policy changed before a compensating review could be submitted. An earlier bot approval may remain active; inspect native reviews and rerun under the current policy.' };
}

function compensationPolicyUnavailable(): ApprovalDecision {
    return { status: 'pending', code: 'compensation-policy-unavailable',
        detail: 'The approval policy could not be reread before a compensating review. An earlier bot approval may remain active; inspect policy access and native reviews before rerunning.' };
}

function compensationEvidenceUnavailable(): ApprovalDecision {
    return { status: 'pending', code: 'compensation-evidence-unavailable',
        detail: 'Current PR evidence could not be reread before a compensating review. An earlier bot approval may remain active; inspect native reviews and rerun the observer.' };
}

function compensationSuperseded(): ApprovalDecision {
    return { status: 'pending', code: 'compensation-superseded',
        detail: 'The PR revision or approval evidence changed before a compensating review. No change request was posted; inspect the current native review and rerun the observer.' };
}

function compensationReviewBody(headSha: string): string {
    return `<!-- copilot:guarded-compensation:v1 head="${headSha}" -->\nCopilot requests changes on this revision because evidence became ineligible after its earlier approval. Inspect the current Review Check and approval assessment before submitting a new revision.`;
}

function sameRevisionAndEvidence(left: ApprovalEvidence, right: ApprovalEvidence): boolean {
    return left.repositoryId === right.repositoryId
        && left.pullNumber === right.pullNumber
        && left.headSha === right.headSha
        && left.baseSha === right.baseSha
        && JSON.stringify(left) === JSON.stringify(right);
}

function approvalReviewBody(headSha: string): string {
    return `<!-- copilot:guarded-approval:v1 head="${headSha}" -->\nCopilot approved this revision (${headSha.slice(0, 7)}) after its configured CI and coverage gates passed and Bugbot reported no blocking findings. GitHub still applies branch rules. Configure a separate human-review requirement if needed; a bot approval may count toward a generic approval minimum.`;
}

function evidenceFailure(cause: unknown, operation: 'evidence' | 'policy' = 'evidence'): ApplicationError {
    return cause instanceof ApplicationError && cause.recovery?.id === 'approval-evidence-read-failed'
        ? cause : approvalEvidenceError(operation, 'transport-unavailable');
}
