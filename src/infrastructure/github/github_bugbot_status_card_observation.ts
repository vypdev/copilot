import { readBugbotProgressCheckObservation } from '../../application/policies/bugbot_progress_check_observation_policy';
import { readBugbotActionableReviewMarker } from '../../application/policies/bugbot_actionable_review_marker_policy';
import type {
    BugbotStatusCardSnapshot, BugbotStatusCardWakeup,
} from '../../application/policies/bugbot_status_card_publication_policy';

export const nativeBugbotAnalysisPath = '.github/workflows/copilot_pull_request.yml';
const reviewSourceEvents = new Map([
    [nativeBugbotAnalysisPath, 'pull_request'],
    ['.github/workflows/copilot_issue_comment.yml', 'issue_comment'],
    ['.github/workflows/copilot_pull_request_comment.yml', 'pull_request_review_comment'],
]);

export interface NativeGithubRun {
    readonly id: number;
    readonly head_sha?: string | null;
    readonly head_branch?: string | null;
    readonly created_at?: string;
    readonly run_attempt?: number;
    readonly path?: string;
    readonly event?: string;
    readonly status?: string | null;
    readonly conclusion?: string | null;
    readonly repository?: { readonly id: number };
    readonly head_repository?: { readonly id: number } | null;
    readonly pull_requests?: readonly {
        readonly number: number;
        readonly head: { readonly sha: string; readonly repo: { readonly id: number } };
        readonly base: { readonly sha: string; readonly repo: { readonly id: number } };
    }[] | null;
}

export interface NativeGithubCheck {
    readonly id: number;
    readonly name: string;
    readonly head_sha: string;
    readonly external_id?: string | null;
    readonly details_url?: string | null;
    readonly status: string;
    readonly conclusion?: string | null;
    readonly app?: { readonly slug?: string } | null;
    readonly output?: { readonly summary?: string | null; readonly text?: string | null } | null;
}

function readExactNativeCheck(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): NativeGithubCheck | undefined {
    const { source, runId, attempt } = wakeup;
    const expectedEvent = reviewSourceEvents.get(run.path ?? '');
    if (!expectedEvent || run.id !== runId || run.run_attempt !== attempt || expectedEvent !== run.event
        || run.repository?.id !== source.repositoryId || run.head_repository?.id !== source.repositoryId
        || checks.total_count !== checks.check_runs.length) return undefined;
    const [pull] = run.pull_requests ?? [];
    if (run.path === nativeBugbotAnalysisPath && !pull) return undefined;
    if (pull && (run.pull_requests?.length !== 1 || pull.number !== source.pullNumber
        || pull.head.sha !== source.head || pull.base.sha !== source.base
        || pull.head.repo.id !== source.repositoryId || pull.base.repo.id !== source.repositoryId)) return undefined;
    const externalId = ['bugbot', source.pullNumber, source.base, source.head, source.policy, runId, attempt].join(':');
    const runUrl = repositoryUrl + '/actions/runs/' + runId + '/attempts/' + attempt;
    const matches = checks.check_runs.filter(check => check.name === 'Copilot / Review' && check.head_sha === source.head
        && check.external_id === externalId && check.app?.slug === 'github-actions'
        && (check.details_url === runUrl || check.details_url === repositoryUrl + '/runs/' + check.id));
    if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id) || matches[0].id < 1) return undefined;
    return matches[0];
}

function readExactNativeBugbotCheck(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): { readonly check: NativeGithubCheck; readonly checkDetails: string; readonly observation: NonNullable<ReturnType<typeof readBugbotProgressCheckObservation>> } | undefined {
    const check = readExactNativeCheck(wakeup, repositoryUrl, run, checks);
    if (!check) return undefined;
    const { source, runId, attempt } = wakeup;
    const externalId = ['bugbot', source.pullNumber, source.base, source.head, source.policy, runId, attempt].join(':');
    const details = [check.output?.summary, check.output?.text].flatMap(text => {
        if (!text) return [];
        const observation = readBugbotProgressCheckObservation(text, externalId);
        return observation && (observation.baseRefSha ?? observation.baseSha) === source.baseRef
            ? [{ text, observation }] : [];
    });
    if (details.length !== 1) return undefined;
    const [{ text: checkDetails, observation }] = details;
    return { check, checkDetails, observation };
}

/** A completed failed Check is eligible only with the trusted producer's exact finding marker. */
export function readNativeBugbotCompletedFindingCheckId(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): number | undefined {
    if (run.path !== nativeBugbotAnalysisPath
        && run.path !== '.github/workflows/copilot_issue_comment.yml') return undefined;
    const check = readExactNativeCheck(wakeup, repositoryUrl, run, checks);
    if (!check || check.status !== 'completed' || check.conclusion !== 'failure'
        || typeof check.output?.summary !== 'string') return undefined;
    const { source, runId, attempt } = wakeup;
    const count = readBugbotActionableReviewMarker(check.output.summary, {
        repositoryId: source.repositoryId, pullNumber: source.pullNumber,
        baseSha: source.base, runId, attempt,
    }, source.head);
    return count === undefined ? undefined : check.id;
}

/** Read after job admission, using the exact native PR run and a complete check list. */
export function readNativeBugbotStatusCardReview(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): (BugbotStatusCardSnapshot['review'] & { readonly checkRunId: number }) | undefined {
    if (run.path !== nativeBugbotAnalysisPath) return undefined;
    const matched = readExactNativeBugbotCheck(wakeup, repositoryUrl, run, checks);
    if (!matched) return undefined;
    const { check, checkDetails, observation } = matched;
    const { runId, attempt } = wakeup;
    const runUrl = repositoryUrl + '/actions/runs/' + runId + '/attempts/' + attempt;
    const interrupted = (run.status === 'completed' && ['failure', 'cancelled', 'timed_out'].includes(run.conclusion ?? ''))
        || (observation.stage === 'finished' && observation.outcome === 'failed' && run.status === 'in_progress');
    if (!interrupted && (run.status !== 'in_progress' || check.status !== 'in_progress')) return undefined;
    return { state: interrupted ? 'interrupted' : 'active', runId, attempt, runUrl, checkDetails, checkRunId: check.id };
}

/** A trusted default-branch recheck owns its own progress Check, even if an older native PR run failed. */
export function readNativeBugbotCommentProgressReview(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): (BugbotStatusCardSnapshot['review'] & { readonly checkRunId: number }) | 'obsolete' | undefined {
    if (run.path !== '.github/workflows/copilot_issue_comment.yml' || run.status !== 'in_progress'
        || run.conclusion != null) return undefined;
    const matched = readExactNativeBugbotCheck(wakeup, repositoryUrl, run, checks);
    if (!matched) return undefined;
    const { check, checkDetails, observation } = matched;
    if (check.status === 'completed') return 'obsolete';
    if (check.status !== 'in_progress') return undefined;
    if (observation.stage === 'finished' && observation.outcome !== 'failed') return 'obsolete';
    const { runId, attempt } = wakeup;
    return { state: observation.stage === 'finished' ? 'interrupted' : 'active', runId, attempt,
        runUrl: repositoryUrl + '/actions/runs/' + runId + '/attempts/' + attempt,
        checkDetails, checkRunId: check.id };
}

/** The protected writer may attest a comment-triggered Review without changing its card projection. */
export function readNativeBugbotSourceReviewCheckId(
    wakeup: BugbotStatusCardWakeup, repositoryUrl: string, run: NativeGithubRun,
    checks: { readonly total_count: number; readonly check_runs: readonly NativeGithubCheck[] },
): number | undefined {
    const matched = readExactNativeBugbotCheck(wakeup, repositoryUrl, run, checks);
    return matched && run.status === 'in_progress' && matched.check.status === 'in_progress'
        ? matched.check.id : undefined;
}
