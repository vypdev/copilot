import { optionalCheckDiagnostic } from '../application/policies/optional_check_diagnostic_policy';
import { createReplyRequestReadPort } from '../infrastructure/composition/reply_request_composition_root';
import * as core from '@actions/core';
import type { Execution } from '../data/model/execution';
import { renderApplicationErrorText } from '../application/policies/application_error_presentation_policy';
import { getResultPayload, type Result } from '../data/model/result';
import { restoreRecommendationState } from '../data/model/recommendation_state';
import type { ConfigurationStorePort } from '../application/ports/configuration_store_ports';
import { PublishResultUseCase } from '../application/usecases/steps/common/publish_resume_use_case';
import { StoreConfigurationUseCase } from '../application/usecases/steps/common/store_configuration_use_case';
import { projectPublishResultContext } from '../application/usecases/steps/common/publish_resume_workflow';
import { projectConfigurationPersistenceContext } from '../application/usecases/steps/common/store_configuration_use_case';

import { logInfo } from '../utils/logger';
import {
    buildActionSummary,
    renderLocalizationSummarySection,
    type ActionSummaryContext,
    type LocalizationSummaryLabels,
} from '../application/policies/action_summary_policy';
import type { CatalogResolutionObservation } from '../domain/message_catalog';
import { resolveActionSummaryCatalog, resolveStaticActionSummaryCatalog, type ActionSummaryMessageCatalog } from '../application/policies/action_summary_message_catalog';
import { lifecycleStateFromLabels } from '../domain/copilot_lifecycle';
import type { CopilotEvidencePort } from '../application/ports/copilot_evidence_ports';
import { buildCopilotEvidence } from '../application/policies/copilot_evidence_policy';
import type { ActionSummaryPort } from '../application/ports/action_summary_ports';
import { ApplicationError, toApplicationError } from '../application/errors/application_error';
import { shouldPersistConfiguration } from '../application/policies/configuration_persistence_policy';
import { renderDeploymentJobSummary } from '../application/policies/deployment_presentation_policy';
import { deploymentCopy, resolveDeploymentCatalog } from '../application/policies/deployment_message_catalog';
import { hasContradictoryBugbotNoFindingsOutcome, projectBugbotResultFindingStates } from '../application/policies/bugbot_result_finding_state_projection_policy';
import { projectBugbotResultTelemetry } from '../application/policies/bugbot_telemetry_projection_policy';
import { countActionableBugbotFindings } from '../domain/bugbot/review_state';
import type { MessageCatalogResolutionPort } from '../application/ports/message_catalog_ports';
import type { ApplicationErrorMessageReader } from '../application/policies/application_error_message_catalog';
import type { BoundPublicationSourceQueryPort } from '../application/ports/publication_freshness_ports';
import { requiredDeploymentFailure } from '../domain/deployment_operation';
import type { BugbotVerificationAuthority } from '../domain/bugbot/verification_receipt';
import type { CopilotEvidence } from '../application/ports/copilot_evidence_ports';
import { encodeBugbotDeferredStatusCardHandoff } from '../application/policies/bugbot_deferred_status_card_handoff_policy';

export interface PendingBugbotStatusCard {
    readonly writerRunId: number;
    readonly title: string;
    readonly pullNumber: number;
    readonly baseSha: string;
    readonly baseRefSha: string;
    readonly headSha: string;
}

export async function finishGithubAction(
    execution: Execution,
    results: Result[],
    issueNotificationPort: ConstructorParameters<typeof PublishResultUseCase>[0],
    configurationStorePort: ConfigurationStorePort,
    evidencePort?: CopilotEvidencePort,
    summaryPort?: ActionSummaryPort,
    catalogResolver?: MessageCatalogResolutionPort,
    publicationSourceQuery?: BoundPublicationSourceQueryPort,
    verificationAuthority?: BugbotVerificationAuthority,
    pendingStatusCard?: PendingBugbotStatusCard,
): Promise<void> {
    const stepCount = results.reduce((acc, result) => acc + (result.steps?.length ?? 0), 0);
    const errorCount = results.reduce((acc, result) => acc + (result.errors?.length ?? 0), 0);
    logInfo(`Publishing result: ${results.length} result(s), ${stepCount} step(s), ${errorCount} error(s).`);

    execution.currentConfiguration.results = results;
    core.setOutput('bugbot-telemetry', JSON.stringify(extractBugbotTelemetry(results)));
    const dryRun = execution.ai.getBugbotReviewConfiguration().publicationMode === 'dry-run'
        || results.some(result => getResultPayload(result.payload)?.dryRun === true);
    const shadowSummary = emitBugbotShadowSummary(results, verificationAuthority?.mode, dryRun);
    const verificationBlocked = results.some(result => getResultPayload(result.payload)?.bugbotPublicationBlocked === true);
    const admissionStopped = execution.issueWorkflowRuntimeMode === 'block' || execution.issueWorkflowRuntimeMode === 'noop';
    const ownsDeploymentPresentation = execution.singleAction.isDeploymentOrchestrationAction;
    if (!dryRun && !verificationBlocked && !admissionStopped && !execution.singleAction.isPublishIssueCommentAction && !ownsDeploymentPresentation) {
        const publicationContext = { ...projectPublishResultContext(execution), progressLinks: progressWorkLinks(execution) };
        const requestRead = publicationContext.requestSource ? createReplyRequestReadPort({
            owner: execution.owner, repository: execution.repo, token: execution.tokens.token,
        }) : undefined;
        const publicationOutcome = await new PublishResultUseCase(
            issueNotificationPort,
            catalogResolver,
            publicationSourceQuery,
            requestRead,
        ).invoke(publicationContext);
        if (publicationOutcome) results.push(publicationOutcome);
    } else if (verificationBlocked) {
        logInfo('Bugbot verification did not authorize publication.');
    } else if (admissionStopped) {
        logInfo('Issue admission stopped: exact recovery is reported only in the Job Summary.');
    } else if (execution.singleAction.isPublishIssueCommentAction || ownsDeploymentPresentation) {
        logInfo('Generic result publication skipped: this single action owns its user-facing presentation.');
    } else {
        logInfo('Bugbot dry-run: result publication and repository configuration persistence are disabled.');
    }
    commitPublishedRecommendationState(execution, results);
    if (!dryRun && !verificationBlocked && shouldPersistConfiguration(execution)) {
        const configuration = projectConfigurationPersistenceContext(execution);
        if (configuration) {
            await new StoreConfigurationUseCase(configurationStorePort).invoke(configuration);
            logInfo('Configuration stored. Finishing.');
        } else {
            logInfo('Configuration persistence skipped: no valid issue target was resolved.');
        }
    } else {
        logInfo('Configuration persistence skipped: this single action does not modify execution configuration.');
    }
    const summary = await writeActionSummary(execution, summaryPort, catalogResolver);
    if (shadowSummary && summaryPort) {
        try { await summaryPort.publish(shadowSummary); }
        catch { logInfo('Bugbot shadow summary could not be appended.'); }
    }
    const completionError = firstApplicationError(results)
        ?? bugbotCompletionError(execution, results, dryRun);
    const pendingResults = results.filter(result => getResultPayload(result.payload)?.statusCardOperation === 'pending');
    const deferEvidence = pendingStatusCard !== undefined || pendingResults.length > 0;
    if (deferEvidence && !completionError && !dryRun && !verificationBlocked) {
        if (!pendingStatusCard || pendingResults.length !== 1) {
            throw new ApplicationError('provider.contract-invalid', 'Bugbot status card handoff is incomplete.');
        }
    }
    let staged = false;
    const optionalEvidenceDiagnostic = !dryRun && !verificationBlocked ? await publishCopilotEvidence(
        execution,
        results,
        summary.text,
        evidencePort,
        catalogResolver,
        deferEvidence && !completionError ? async evidence => {
            if (!pendingStatusCard || !evidencePort) throw new ApplicationError('provider.contract-invalid', 'Bugbot status card handoff is missing.');
            await stageBugbotDeferredStatusCard(execution, evidence, evidencePort, pendingStatusCard, verificationAuthority);
            staged = true;
        } : undefined,
        pendingStatusCard,
    ) : undefined;
    if (deferEvidence && !completionError && !staged) {
        throw new ApplicationError('provider.contract-invalid', 'Bugbot Review Check evidence is missing from the deferred handoff.');
    }
    if (!dryRun && (!deferEvidence || completionError)) {
        try {
            const evidenceToken = process.env.COPILOT_EVIDENCE_TOKEN?.trim() || execution.tokens.token;
            if (verificationBlocked) {
                await evidencePort?.retireLiveReviews?.(execution.owner, execution.repo, evidenceToken, 'failure');
            } else {
                await evidencePort?.retireLiveReviews?.(execution.owner, execution.repo, evidenceToken);
            }
        } catch {
            logInfo('An unfinished Bugbot progress check could not be closed. The native workflow owns the final status.');
        }
    }
    if (optionalEvidenceDiagnostic && summaryPort) {
        try { await summaryPort.publish(optionalEvidenceDiagnostic.text); }
        catch { logInfo(optionalEvidenceDiagnostic.summaryAppendFailure); }
    }
    if (completionError) {
        const primaryText = renderApplicationErrorText(completionError, summary.errorMessage);
        const presentationFailure = ownsDeploymentPresentation
            && completionError.code !== 'workflow.deployment-presentation-failed'
            ? results.flatMap(result => result.errors ?? []).find(
                error => error.code === 'workflow.deployment-presentation-failed')
            : undefined;
        core.setFailed(presentationFailure
            ? `${primaryText}\n\n${renderApplicationErrorText(presentationFailure, summary.errorMessage)}`
            : primaryText);
    }
}

/** The PAT-authored PR route owns only review presentation and its Check. */
export async function finishBotAuthoredPullRequestReview(
    execution: Execution,
    results: Result[],
    evidencePort: CopilotEvidencePort,
    pendingStatusCard?: PendingBugbotStatusCard,
    verificationAuthority?: BugbotVerificationAuthority,
    reviewCatalog?: ActionSummaryMessageCatalog,
): Promise<string | undefined> {
    const pendingResults = results.filter(result => getResultPayload(result.payload)?.statusCardOperation === 'pending');
    if (pendingStatusCard || pendingResults.length) {
        if (!pendingStatusCard || pendingResults.length !== 1) {
            throw new ApplicationError('provider.contract-invalid', 'Bot-triggered PR review has no exact status card handoff.');
        }
    }
    // Omit an approval receipt: the bot-authored route can report its Review
    // Check but must never become an approval authority for its own PR.
    const catalog = reviewCatalog ?? resolveStaticActionSummaryCatalog(execution.locale.pullRequest);
    const evidence = buildCopilotEvidence({ eventName: execution.eventName,
        headSha: execution.inputs?.pull_request?.head?.sha,
        summary: catalog.message('summary.botAuthoredReview'),
        locale: execution.locale.pullRequest,
        catalog,
        results, failOnUnresolvedFindings: execution.ai.getBugbotReviewConfiguration().failOnUnresolved });
    const dryRun = execution.ai.getBugbotReviewConfiguration().publicationMode === 'dry-run'
        || results.some(result => getResultPayload(result.payload)?.dryRun === true);
    const completionError = firstApplicationError(results)
        ?? (results.some(result => !result.success)
            ? new ApplicationError('workflow.failed', 'Bot-triggered pull-request analysis did not complete.')
            : bugbotCompletionError(execution, results, dryRun));
    if (dryRun) {
        if (completionError) throw completionError;
        return;
    }
    if (!evidence || evidence.name !== 'Copilot / Review') {
        if (completionError) {
            const token = process.env.COPILOT_EVIDENCE_TOKEN?.trim() || execution.tokens.token;
            try { await evidencePort.retireLiveReviews?.(execution.owner, execution.repo, token, 'failure'); }
            catch { logInfo('The failed bot-authored Review Check could not be retired. Inspect the native workflow.'); }
            throw completionError;
        }
        if (pendingStatusCard) throw new ApplicationError('provider.contract-invalid', 'Bot-triggered PR review has no Review Check evidence.');
        return;
    }
    if (completionError) {
        const token = process.env.COPILOT_EVIDENCE_TOKEN?.trim() || execution.tokens.token;
        try {
            await evidencePort.publish(evidence, execution.owner, execution.repo, token);
        } catch {
            try { await evidencePort.retireLiveReviews?.(execution.owner, execution.repo, token, 'failure'); }
            catch { logInfo('The failed bot-authored Review Check could not be retired. Inspect the native workflow.'); }
        }
        throw completionError;
    }
    if (pendingStatusCard) {
        await stageBugbotDeferredStatusCard(execution, evidence, evidencePort, pendingStatusCard, verificationAuthority);
        return;
    }
    const dedicatedToken = process.env.COPILOT_EVIDENCE_TOKEN?.trim();
    const token = dedicatedToken || execution.tokens.token;
    try {
        await evidencePort.publish(evidence, execution.owner, execution.repo, token);
    } catch (error) {
        const diagnostic = optionalCheckDiagnostic(evidence,
            dedicatedToken ? 'dedicated-evidence-token' : 'action-token-fallback', error, catalog);
        logInfo(diagnostic);
        try { await evidencePort.retireLiveReviews?.(execution.owner, execution.repo, token, 'failure'); }
        catch { logInfo('The unconfirmed bot-authored Review Check could not be retired. Inspect the native workflow.'); }
        return diagnostic;
    }
}

async function stageBugbotDeferredStatusCard(
    execution: Execution,
    evidence: CopilotEvidence,
    evidencePort: CopilotEvidencePort,
    pendingStatusCard: PendingBugbotStatusCard,
    verificationAuthority?: BugbotVerificationAuthority,
): Promise<void> {
    const encoded = encodeBugbotDeferredStatusCardHandoff({
        version: 1,
        repositoryId: Number(execution.inputs?.repository?.id),
        pullNumber: pendingStatusCard.pullNumber,
        sourceRunId: Number(process.env.GITHUB_RUN_ID),
        sourceAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
        writerRunId: pendingStatusCard.writerRunId,
        writerTitle: pendingStatusCard.title,
        baseSha: pendingStatusCard.baseSha,
        baseRefSha: pendingStatusCard.baseRefSha,
        headSha: pendingStatusCard.headSha,
        policyDigest: verificationAuthority?.policyDigest ?? 'default',
        evidence,
    });
    if (!encoded) throw new ApplicationError('provider.contract-invalid', 'Bugbot status card handoff could not be validated.');
    if (!evidencePort.deferReview) throw new ApplicationError('provider.contract-invalid', 'The live Bugbot Review Check cannot be marked pending.');
    const writerRunUrl = `${progressWorkLinks(execution).repositoryUrl}/actions/runs/${pendingStatusCard.writerRunId}`;
    core.setOutput('bugbot-status-card-head', evidence.headSha);
    try {
        await evidencePort.deferReview(evidence.headSha, execution.owner, execution.repo,
            process.env.COPILOT_EVIDENCE_TOKEN?.trim() || execution.tokens.token, writerRunUrl);
    } catch (error) {
        throw toApplicationError(error, 'workflow.status-card-publication-failed',
            'The pending Bugbot Review Check could not be updated after writer dispatch.');
    }
    core.setOutput('bugbot-status-card-handoff', encoded);
}

/** Content-free counts only; an enforced projection is not a shadow approval receipt. */
export function emitBugbotShadowSummary(
    results: readonly Result[], mode: BugbotVerificationAuthority['mode'] = 'shadow', dryRun = false,
): string | undefined {
    const enforced = mode === 'enforced' && !dryRun;
    const reports = results.flatMap(result => {
        const report = getResultPayload(result.payload)?.bugbotShadowVerification as
            import('../application/usecases/steps/commit/bugbot/observe_bugbot_shadow_verification').BugbotShadowVerificationReport | undefined;
        if (!report || !Array.isArray(report.candidates)) return [];
        return [{
            detector: report.resolvedModel, detectorProvider: report.provider,
            detectorModelProvider: report.detectorModelProvider, detectorEffort: report.detectorEffort,
            verifier: report.verifier, head: report.review?.headSha, detectionUnavailable: report.detectionUnavailable === true,
            superseded: report.superseded === true, timing: report.timing,
            verificationMode: enforced ? 'enforced' : 'shadow',
            verifiedProjection: enforced ? report.publicationSimulation?.status : undefined,
            ...(!enforced ? { simulatedVerification: report.publicationSimulation?.status } : {}),
            ...(!enforced && report.publicationSimulation ? { approvalReceipt: {
                mode: 'shadow', publication: 'simulated', approvalEligible: false,
                headSha: report.review?.headSha, baseSha: report.review?.baseSha, pullNumber: report.review?.pullRequest,
                verification: report.publicationSimulation.status,
            } } : {}),
            candidates: report.candidates.length,
            confirmed: report.candidates.filter(candidate => candidate.status === 'verdict' && candidate.verdict === 'confirmed').length,
            refuted: report.candidates.filter(candidate => candidate.status === 'verdict' && candidate.verdict === 'refuted').length,
            inconclusive: report.candidates.filter(candidate => candidate.status === 'verdict' && candidate.verdict === 'inconclusive').length,
            technicalFailures: report.candidates.filter(candidate => candidate.status === 'technical-failure').length,
        }];
    });
    if (!reports.length) return undefined;
    core.setOutput('bugbot-verification-summary', JSON.stringify(reports));
    if (!enforced) core.setOutput('bugbot-shadow-summary', JSON.stringify(reports));
    return [enforced ? '### Bugbot verification' : '### Bugbot shadow verification', '', ...reports.map(report => {
        if (report.detectionUnavailable) return '- Detection did not produce a complete review.';
        const prefix = report.superseded ? 'Superseded: ' : '';
        const counts = `${prefix}${report.candidates} candidate(s): ${report.confirmed} confirmed, ${report.refuted} refuted, ${report.inconclusive} inconclusive, ${report.technicalFailures} technical failure(s).`;
        if (!enforced) return `- ${counts} This observation does not control publication or approval.`;
        const consequence = report.verifiedProjection === 'complete'
            ? 'The verified projection controls finding eligibility; final publication and approval still require their own checks.'
            : report.verifiedProjection === 'incomplete'
                ? 'Only confirmed findings may proceed; the review remains incomplete and cannot authorize approval.'
                : 'Verification did not authorize finding publication or approval.';
        return `- ${counts} ${consequence}`;
    }), ''].join('\n');
}

interface WrittenActionSummary {
    readonly text: string;
    readonly errorMessage: ApplicationErrorMessageReader;
}

function actionSummaryContext(
    execution: Execution,
    catalogResolutions: readonly CatalogResolutionObservation[],
): ActionSummaryContext {
    const locale = execution.locale;
    return Object.freeze({
        owner: execution.owner,
        repository: execution.repo,
        progressLinks: progressWorkLinks(execution),
        eventName: execution.eventName,
        issueNumber: execution.issue?.number ?? -1,
        pullRequestNumber: execution.pullRequest?.number ?? -1,
        lifecycleState: lifecycleStateFromLabels(
            execution.isPullRequest
                ? execution.labels?.currentPullRequestLabels ?? []
                : execution.labels?.currentIssueLabels ?? [],
            execution.labels?.lifecycle,
        ),
        pullRequestDescriptionMode: execution.ai.getPullRequestDescriptionMode(),
        failOnUnresolvedFindings: execution.ai.getBugbotReviewConfiguration().failOnUnresolved,
        locale: Object.freeze({
            repository: locale.repository,
            issue: locale.issue,
            pullRequest: locale.pullRequest,
        }),
        catalogResolutions,
        results: execution.currentConfiguration.results,
    });
}

function progressWorkLinks(execution: Execution): { repositoryUrl: string; runUrl?: string } {
    const server = process.env.GITHUB_SERVER_URL ?? '';
    const origin = /^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/u.test(server) ? server : 'https://github.com';
    const repositoryUrl = `${origin}/${encodeURIComponent(execution.owner)}/${encodeURIComponent(execution.repo)}`;
    const runId = process.env.GITHUB_RUN_ID ?? '';
    const attempt = process.env.GITHUB_RUN_ATTEMPT ?? '';
    return { repositoryUrl, ...(process.env.GITHUB_REPOSITORY === `${execution.owner}/${execution.repo}`
        && /^\d+$/u.test(runId) && /^\d+$/u.test(attempt) ? { runUrl: `${repositoryUrl}/actions/runs/${runId}/attempts/${attempt}` } : {}) };
}

function extractBugbotTelemetry(results: readonly Result[]): unknown[] {
    return results.flatMap((result) => {
        const snapshot = getResultPayload(result.payload)?.bugbotTelemetry;
        return snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? [snapshot] : [];
    });
}

async function writeActionSummary(
    execution: Execution,
    summaryPort?: ActionSummaryPort,
    catalogResolver?: MessageCatalogResolutionPort,
): Promise<WrittenActionSummary> {
    const admissionStopped = execution.issueWorkflowRuntimeMode === 'block' || execution.issueWorkflowRuntimeMode === 'noop';
    const operation = execution.currentConfiguration.deploymentOrchestration;
    const locale = execution.locale;
    const summaryLocale = !admissionStopped && execution.singleAction.isDeploymentOrchestrationAction && operation
        ? operation.locale
        : locale;
    let body: string;
    let localizationLabels: LocalizationSummaryLabels | undefined;
    let appendLocalizationEvidence = false;
    let errorMessage: ApplicationErrorMessageReader;
    if (!admissionStopped && execution.singleAction.isDeploymentOrchestrationAction && operation) {
        const effectiveLocale = operation.locale;
        const catalog = await resolveDeploymentCatalog(
            effectiveLocale.repository,
            execution.ai.getAgentConfiguration('planner'),
            catalogResolver,
        );
        const messages = deploymentCopy(catalog);
        errorMessage = (id, variables) => catalog.message(id, variables);
        localizationLabels = {
            heading: messages.localization,
            property: messages.property,
            value: messages.value,
            repositoryLocale: messages.repositoryLocaleLabel,
            issueLocale: messages.issueLocaleLabel,
            pullRequestLocale: messages.pullRequestLocaleLabel,
            catalogResolution: messages.catalogResolution,
            descriptors: messages.descriptors,
            reason: messages.reason,
        };
        appendLocalizationEvidence = true;
        body = renderDeploymentJobSummary(operation, {
            issueCompletionPending: execution.currentConfiguration.results.some(result =>
                getResultPayload(getResultPayload(result.payload)?.deployment)?.issueCompletionVerified === false),
            owner: execution.owner,
            repository: execution.repo,
            issue: execution.singleAction.issue,
            repositoryLocale: effectiveLocale.repository,
            issueLocale: effectiveLocale.issue,
            pullRequestLocale: effectiveLocale.pullRequest,
            packageName: execution.owner === 'vypdev' && execution.repo === 'copilot' ? '@vypdev/copilot' : undefined,
            workflowRunUrl: process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
                ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
                : undefined,
        }, operation.phase === 'blocked' ? requiredDeploymentFailure(operation).previousPhase : undefined, catalog);
    } else {
        const catalog = admissionStopped
            ? resolveStaticActionSummaryCatalog(locale.repository)
            : await resolveActionSummaryCatalog(
            locale.repository,
            execution.ai.getAgentConfiguration('planner'),
            catalogResolver,
        );
        errorMessage = (id, variables) => catalog.message(id, variables);
        body = buildActionSummary(
            actionSummaryContext(execution, catalogResolver?.observations?.() ?? []),
            catalog,
        );
    }
    const localizationEvidence = appendLocalizationEvidence
        ? renderLocalizationSummarySection({
            repository: summaryLocale.repository,
            issue: summaryLocale.issue,
            pullRequest: summaryLocale.pullRequest,
        }, catalogResolver?.observations?.() ?? [], localizationLabels)
        : '';
    const summaryText = [body, localizationEvidence].filter(Boolean).join('\n\n');
    if (!summaryPort) return { text: summaryText, errorMessage };
    try {
        await summaryPort.publish(summaryText);
    } catch (error) {
        logInfo(toApplicationError(error, 'provider.unavailable', 'Could not write the GitHub Actions summary.').message);
    }
    return { text: summaryText, errorMessage };
}

interface OptionalEvidenceDiagnostic { readonly text: string; readonly summaryAppendFailure: string }

async function publishCopilotEvidence(
    execution: Execution,
    results: Result[],
    summary: string,
    evidencePort: CopilotEvidencePort | undefined,
    catalogResolver?: MessageCatalogResolutionPort,
    stage?: (evidence: CopilotEvidence) => Promise<void>,
    pendingStatusCard?: PendingBugbotStatusCard,
): Promise<OptionalEvidenceDiagnostic | undefined> {
    if (!evidencePort && !stage) return;
    const headSha = execution.inputs?.pull_request?.head?.sha
        || (execution.isPush ? process.env.GITHUB_SHA : undefined);
    const pull = execution.inputs?.pull_request;
    const native = pull && {
        repositoryId: Number(execution.inputs?.repository?.id),
        pullNumber: Number(execution.pullRequest.number),
        // The authenticated terminal handoff pins the comparison actually
        // reviewed. A reopened event can retain an older base SHA.
        baseSha: pendingStatusCard?.baseSha ?? String(pull.base?.sha ?? ''),
        runId: Number(process.env.GITHUB_RUN_ID),
        attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    };
    const evidenceInput = {
        bugbotNativeAttempt: native,
        eventName: execution.eventName,
        headSha,
        summary,
        results,
        failOnUnresolvedFindings: execution.ai.getBugbotReviewConfiguration().failOnUnresolved,
    };
    if (!buildCopilotEvidence(evidenceInput)) return;
    const locale = execution.locale;
    const surfaceLocale = execution.isPullRequest
        ? locale.pullRequest
        : execution.isIssue ? locale.issue : locale.repository;
    const catalog = await resolveActionSummaryCatalog(
        surfaceLocale,
        execution.ai.getAgentConfiguration('planner'),
        catalogResolver,
    );
    const evidenceSummary = surfaceLocale === locale.repository
        ? summary
        : buildActionSummary(
            actionSummaryContext(execution, catalogResolver?.observations?.() ?? []),
            catalog,
        );
    const evidence = buildCopilotEvidence({
        ...evidenceInput,
        summary: evidenceSummary,
        locale: surfaceLocale,
        catalog,
    });
    if (!evidence) return;
    if (stage) {
        await stage(evidence);
        logInfo('Bugbot Review Check awaits the exact status card writer acknowledgment.');
        return;
    }
    const dedicatedToken = process.env.COPILOT_EVIDENCE_TOKEN?.trim();
    const evidenceToken = dedicatedToken || execution.tokens.token;
    try {
        await evidencePort!.publish(evidence, execution.owner, execution.repo, evidenceToken);
        logInfo(`Published ${evidence.name} Check Run for ${evidence.headSha}.`);
    } catch (error) {
        const diagnostic = optionalCheckDiagnostic(evidence, dedicatedToken ? 'dedicated-evidence-token' : 'action-token-fallback', error, catalog);
        logInfo(diagnostic);
        return { text: diagnostic, summaryAppendFailure: catalog.message('summary.optionalEvidenceSummaryUnavailable') };
    }
}

function bugbotCompletionError(
    execution: Execution,
    results: readonly Result[],
    dryRun: boolean,
): ApplicationError | undefined {
    if (dryRun) return undefined;
    const projection = projectBugbotResultFindingStates(results);
    const telemetry = projectBugbotResultTelemetry(results);
    if (projection.status === 'invalid' || telemetry.status === 'invalid') {
        return new ApplicationError('provider.contract-invalid', 'Bugbot finding-state evidence is malformed.');
    }
    if (projection.status === 'absent') return undefined;
    if (projection.counts.unknown > 0) {
        return new ApplicationError('provider.contract-invalid', 'Bugbot finding-state evidence could not be verified.');
    }
    const actionable = countActionableBugbotFindings(projection.counts);
    if (hasContradictoryBugbotNoFindingsOutcome(telemetry, projection)) {
        return new ApplicationError('provider.contract-invalid', 'Bugbot outcome conflicts with actionable finding-state evidence.');
    }
    if (
        execution.ai.getBugbotReviewConfiguration().failOnUnresolved
        && actionable > 0
    ) {
        if (telemetry.status !== 'valid' || telemetry.telemetry.outcome !== 'completed') {
            return new ApplicationError('workflow.review-incomplete', 'Bugbot actionable findings do not establish a complete review.');
        }
        return new ApplicationError('workflow.actionable-findings', 'Bugbot completed the review with unresolved actionable findings.');
    }
    return undefined;
}

function commitPublishedRecommendationState(execution: Execution, results: Result[]): void {
    const pendingState = results
        .map((result) => getResultPayload(result.payload)?.recommendationState)
        .map(restoreRecommendationState)
        .find((state) => state !== undefined);
    if (!pendingState) return;

    const publicationFailed = execution.currentConfiguration.results.some(
        (result) => result.id === 'PublishResultUseCase' && !result.success,
    );
    if (!publicationFailed) {
        execution.currentConfiguration.recommendationState = pendingState;
    }
}

function firstApplicationError(results: readonly Result[]): Result['errors'][number] | undefined {
    for (const result of results) {
        if (result.errors && result.errors.length > 0) {
            return result.errors[0];
        }
    }
    return undefined;
}
