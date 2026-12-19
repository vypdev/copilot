import type { BugbotReviewProgressPort } from '../../application/ports/bugbot_review_progress_ports';
import type { CopilotLiveReviewCheck } from '../../application/ports/copilot_evidence_ports';
import type { ActionSummaryPort } from '../../application/ports/action_summary_ports';
import { renderBugbotLiveProgress } from '../../application/policies/bugbot_live_progress_presentation_policy';
import { buildBugbotProgressCheckMarker } from '../../application/policies/bugbot_progress_check_observation_policy';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { logInfo } from '../../application/ports/logging_ports';

interface NativeReviewProgressContext {
    readonly runId: number;
    readonly attempt: number;
    readonly runUrl: string;
    readonly pullNumber?: number;
    readonly expectedHead?: string;
    readonly expectedBase?: string;
    readonly allowSelectedHead?: boolean;
    /** A reopened event can carry an older base after the target branch advances. */
    readonly allowSelectedBase?: boolean;
    readonly policy?: string;
}

/** Reports native progress on the one check owned by this invocation. */
export function githubBugbotReviewProgress(
    context: NativeReviewProgressContext,
    summary: ActionSummaryPort,
    current: (number: number) => Promise<{ headSha?: string; baseSha?: string; baseRefSha?: string; state?: string } | undefined>,
    observeCheck: (check: CopilotLiveReviewCheck) => Promise<void>,
    wakeStatusCard?: BugbotReviewProgressPort['observe'],
    recordSelectedHead?: (headSha: string) => void,
): BugbotReviewProgressPort {
    let checkStarted = false;
    let sequence = 0;
    let selectedHead = context.expectedHead;
    let selectedBase = context.expectedBase;
    let diagnosed = false;
    const unavailable = (reason: string): void => {
        if (diagnosed) return;
        diagnosed = true;
        logInfo(`Bugbot live Review Check was not updated for this observation: ${reason}.`);
    };
    return { async observe(observation, dryRun, locale) {
        if (!Number.isSafeInteger(observation.sequence) || observation.sequence <= sequence) return;
        sequence = observation.sequence;
        const view = renderBugbotLiveProgress(observation, locale, context.runUrl);
        if (observation.stage === 'finished') await summary.publish(view.summary + '\n\n');
        if (dryRun || observation.outcome === 'superseded') return;
        if (observation.pullNumber !== context.pullNumber) return unavailable('the PR number differs from the event');
        if (!context.allowSelectedHead && !selectedHead) return unavailable('the event head is missing');
        if (!context.allowSelectedHead && !context.allowSelectedBase && !selectedBase) return unavailable('the event base is missing');
        if (selectedHead !== undefined && observation.headSha !== selectedHead) return unavailable('the PR head differs from the event');
        if (selectedBase !== undefined && observation.baseSha !== selectedBase) return unavailable('the PR base differs from the event');
        if (!observation.baseSha) return unavailable('the PR base is invalid');
        if (observation.stage === 'finished' && !checkStarted) return unavailable('no live Check was established before completion');
        const live = await current(observation.pullNumber);
        // Preparation precedes comparison pinning. Only this trusted read may
        // fill the initially absent live ref; later observations retain theirs.
        if (observation.stage === 'preparing' && observation.baseRefSha === undefined
            && canonicalGitObjectId(live?.baseRefSha)) {
            observation = { ...observation, baseRefSha: canonicalGitObjectId(live!.baseRefSha) };
        }
        if (live?.state !== 'open') return unavailable('the authenticated PR is no longer open');
        if (canonicalGitObjectId(live.headSha) !== observation.headSha) return unavailable('the authenticated PR head changed');
        if (live.baseSha !== observation.baseSha) return unavailable('the authenticated PR base changed');
        if (live.baseRefSha !== (observation.baseRefSha ?? observation.baseSha)) return unavailable('the target branch changed');
        selectedHead = observation.headSha;
        selectedBase = observation.baseSha;
        const externalId = `bugbot:${observation.pullNumber}:${observation.baseSha}:${observation.headSha}:${context.policy ?? 'default'}:${context.runId}:${context.attempt}`;
        const observationMarker = buildBugbotProgressCheckMarker(observation, externalId);
        // The Check create can succeed even when its response is lost. Emit the
        // recovery identity before that write so the dependent job can inspect
        // and settle the exact live Check on an interrupted source run.
        recordSelectedHead?.(observation.headSha);
        await observeCheck({ ...view, summary: observationMarker ? view.summary + '\n\n' + observationMarker : view.summary,
            headSha: observation.headSha, runUrl: context.runUrl, externalId });
        checkStarted = true;
        if (observationMarker) await wakeStatusCard?.(observation, false, locale);
    } };
}
