import type { AgentConfiguration } from '../../../../../domain/agent';
import type { BugbotContextPorts } from '../../../../ports/bugbot_context_ports';
import type { BugbotReviewSourcePort } from '../../../../ports/bugbot_review_source_ports';
import type { FindingsQueryPort } from '../../../../ports/agent_findings_ports';
import type { BugbotShadowVerificationPort } from '../../../../ports/bugbot_shadow_verification_ports';
import { ApplicationError } from '../../../../errors/application_error';
import { PullRequestReviewOperationError } from '../../../../ports/pull_request_review_errors';
import { BugbotReviewCompletenessError } from '../../../../../domain/bugbot/framed_review';
import { admitIsolatedShadow, identifyIsolatedShadowStaleSides, ISOLATED_SHADOW_CANDIDATE_LIMIT, projectIsolatedShadowOutcome,
    type IsolatedShadowAdmission, type IsolatedShadowOutcome } from '../../../../policies/isolated_bugbot_shadow_policy';
import { BugbotCandidateTrace } from './bugbot_candidate_trace';
import { BugbotReviewTelemetry } from './bugbot_review_telemetry';
import { preflightBugbotContext, loadBugbotContext } from './load_bugbot_context_use_case';
import { analyzeBugbotRevision } from './analyze_bugbot_revision_use_case';
import { hasNewerBugbotRevision } from './bugbot_review_freshness';
import { observeBugbotShadowVerification, type BugbotShadowVerificationReport } from './observe_bugbot_shadow_verification';
import type { BugbotReviewOperationContext } from './bugbot_review_operation_context';

export class IsolatedShadowPilotPhaseError extends Error {
    constructor(readonly phase: string, readonly reason: string, readonly cause: unknown) {
        super(`Isolated shadow pilot ${phase}: ${reason}.`);
    }
}

async function inPhase<T>(phase: string, run: () => Promise<T>): Promise<T> {
    try { return await run(); }
    catch (cause) {
        const reason = cause instanceof ApplicationError ? cause.code
            : cause instanceof PullRequestReviewOperationError ? `provider-${cause.operation}`
            : cause instanceof BugbotReviewCompletenessError ? `evidence-${cause.facts.resource}`
            : 'unavailable';
        throw new IsolatedShadowPilotPhaseError(phase, reason, cause);
    }
}

export interface IsolatedShadowPilotPorts {
    readonly context: BugbotContextPorts;
    readonly source: BugbotReviewSourcePort;
    readonly detector: FindingsQueryPort;
    readonly verifier: BugbotShadowVerificationPort;
}

/** Safe scalar progress retained by the Action when a later read or verifier fails. */
export interface IsolatedShadowPilotProgress {
    readonly candidates: number;
    readonly verified: number;
    readonly bInvoked: IsolatedShadowOutcome['bInvoked'];
}

/** An A/B review with no mutation or publication capability in its dependency graph. */
export async function runIsolatedShadowPilot(
    admission: IsolatedShadowAdmission,
    detector: Readonly<AgentConfiguration>,
    verifier: Readonly<AgentConfiguration>,
    ports: IsolatedShadowPilotPorts,
    signal?: AbortSignal,
    onProgress?: (progress: IsolatedShadowPilotProgress) => void,
): Promise<IsolatedShadowOutcome> {
    let candidateCount = 0;
    let completedReport: BugbotShadowVerificationReport | undefined;
    let verificationStarted = false;
    try {
        if (signal?.aborted) return projectIsolatedShadowOutcome(0, undefined, false, true);
        if (!ports.context.getSourceBoundPullRequest) throw new ApplicationError('configuration.unsupported', 'Source-bound PR reads are unavailable.');
        const pull = await inPhase('admission', () => ports.context.getSourceBoundPullRequest!(admission.pullNumber));
        const decision = admitIsolatedShadow(admission, pull);
        if (decision === 'rejected') throw new ApplicationError('validation.invalid-input', 'Pilot admission rejected the caller, trusted workflow, or requested identity.');
        if (decision === 'stale') return { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'admission',
            staleSides: identifyIsolatedShadowStaleSides(admission, pull) };
        if (signal?.aborted) return projectIsolatedShadowOutcome(0, undefined, false, true);
        const operation: BugbotReviewOperationContext = {
            repository: { owner: admission.owner, name: admission.repository, id: admission.repositoryId },
            target: { issueNumber: admission.pullNumber, isPullRequest: true, pullRequestNumber: admission.pullNumber,
                headBranch: pull.headRef, commitBranch: pull.headRef, baseBranch: pull.baseRef ?? admission.baseRef,
                pullRequestAction: 'synchronize', draft: pull.draft },
            trigger: { kind: 'pull_request', expectedHeadSha: admission.headSha, headOwner: admission.owner },
            ignorePatterns: ['build/*', 'specs/CATALOG.md', 'quality/bugbot/evidence/issue-*/*.jsonl',
                'quality/bugbot/evidence/issue-*/*.log.gz'],
            organizationRules: [],
            locale: { issue: 'en-US', pullRequest: 'en-US' },
            ...(signal ? { signal } : {}),
            analysis: { agentConfiguration: detector, minimumSeverity: 'info', commentLimit: ISOLATED_SHADOW_CANDIDATE_LIMIT,
                reviewConfiguration: { publicationMode: 'dry-run', effort: 'smart', reviewDrafts: true,
                    traceRules: false, suggestedChanges: false, telemetry: false, failOnUnresolved: false } },
        };
        const request = {
            target: { repository: operation.repository, triggerKind: 'pull_request', issueNumber: admission.pullNumber,
                headOwner: admission.owner, headRef: pull.headRef, expectedHeadSha: admission.headSha,
                pullRequestSelection: { kind: 'event' as const, number: admission.pullNumber } },
            ignorePatterns: operation.ignorePatterns, organizationRules: operation.organizationRules,
        };
        const preflight = await inPhase('preflight', () => preflightBugbotContext(request, ports.context));
        if (!preflight.canonicalPullRequest || admitIsolatedShadow(admission, preflight.canonicalPullRequest) !== 'accepted') {
            return { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'preflight',
                staleSides: preflight.canonicalPullRequest ? identifyIsolatedShadowStaleSides(admission, preflight.canonicalPullRequest) : ['source'] };
        }
        if (signal?.aborted) return projectIsolatedShadowOutcome(0, undefined, false, true);
        const context = await inPhase('context', () => loadBugbotContext(request, ports.context, preflight, ports.source, true));
        if (!context.canonicalPullRequest || admitIsolatedShadow(admission, context.canonicalPullRequest) !== 'accepted') {
            return { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'context',
                staleSides: context.canonicalPullRequest ? identifyIsolatedShadowStaleSides(admission, context.canonicalPullRequest) : ['source'] };
        }
        if (await hasNewerBugbotRevision(context, ports.context, 'before-publication', true)) {
            return { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'context', staleSides: ['source'] };
        }
        if (signal?.aborted) return projectIsolatedShadowOutcome(0, undefined, false, true);
        const trace = new BugbotCandidateTrace();
        const telemetry = new BugbotReviewTelemetry(operation);
        const started = Date.now();
        let sourceDriftObserved = false;
        let prepared;
        try {
            prepared = await inPhase('detection', () => analyzeBugbotRevision(operation, context, { agent: ports.detector, telemetry, trace,
                isSourceCurrent: async () => {
                    const moved = await hasNewerBugbotRevision(context, ports.context, 'before-publication', true);
                    sourceDriftObserved ||= moved;
                    return !moved;
                } }));
        } catch (error) {
            if (error instanceof IsolatedShadowPilotPhaseError && error.cause instanceof BugbotReviewCompletenessError
                && error.cause.facts.resource === 'identity') {
                const current = await inPhase('detection-source', () => ports.context.getSourceBoundPullRequest!(admission.pullNumber));
                const sides = identifyIsolatedShadowStaleSides(admission, current);
                if (sides.length > 0 || sourceDriftObserved
                    || await hasNewerBugbotRevision(context, ports.context, 'before-publication', true)) {
                    return { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'detection',
                        staleSides: sides.length > 0 ? sides : ['source'] };
                }
            }
            throw error;
        }
        if (!prepared) throw new ApplicationError('agent.failed', 'Detector A did not return a valid analysis.');
        const findings = prepared.activeFindings ?? prepared.toPublish;
        candidateCount = findings.length;
        onProgress?.({ candidates: candidateCount, verified: 0, bInvoked: false });
        const sourceMovedAfterDetection = await hasNewerBugbotRevision(context, ports.context, 'before-publication', true);
        if (signal?.aborted) return projectIsolatedShadowOutcome(candidateCount, undefined, false, true);
        if (sourceMovedAfterDetection) {
            return { ...projectIsolatedShadowOutcome(candidateCount, undefined, false), state: 'stale', phase: 'detection', staleSides: ['source'] };
        }
        if (candidateCount === 0) return projectIsolatedShadowOutcome(0, undefined, context.coverage.status === 'complete');
        const bounded = findings.slice(0, ISOLATED_SHADOW_CANDIDATE_LIMIT);
        verificationStarted = true;
        onProgress?.({ candidates: candidateCount, verified: 0, bInvoked: 'unknown' });
        const report = await inPhase('verification', () => observeBugbotShadowVerification(operation, context, {
            ...prepared, activeFindings: bounded, toPublish: bounded, overflowCount: 0,
            resolvedFindingIds: new Set<string>(), resolvedFindingResolutions: new Map(),
        }, ports.verifier, trace, Date.now() - started, verifier));
        completedReport = report;
        const completed = projectIsolatedShadowOutcome(candidateCount, report, false);
        onProgress?.({ candidates: candidateCount, verified: completed.verified, bInvoked: completed.bInvoked });
        if (signal?.aborted) return projectIsolatedShadowOutcome(candidateCount, report, false, true);
        if (await hasNewerBugbotRevision(context, ports.context, 'before-publication', true)) {
            return { ...projectIsolatedShadowOutcome(candidateCount, report, false), state: 'stale', phase: 'verification', staleSides: ['source'] };
        }
        if (signal?.aborted) return projectIsolatedShadowOutcome(candidateCount, report, false, true);
        return projectIsolatedShadowOutcome(candidateCount, report, context.coverage.status === 'complete');
    } catch (error) {
        if (signal?.aborted) {
            const canceled = projectIsolatedShadowOutcome(candidateCount, completedReport, false, true);
            return verificationStarted && !completedReport ? { ...canceled, bInvoked: 'unknown' } : canceled;
        }
        throw error;
    }
}
