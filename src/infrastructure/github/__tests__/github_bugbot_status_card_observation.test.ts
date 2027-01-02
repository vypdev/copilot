import { buildBugbotProgressCheckMarker } from '../../../application/policies/bugbot_progress_check_observation_policy';
import { buildBugbotActionableReviewMarker } from '../../../application/policies/bugbot_actionable_review_marker_policy';
import { nativeBugbotAnalysisPath, readNativeBugbotCompletedFindingCheckId, readNativeBugbotSourceReviewCheckId,
    readNativeBugbotStatusCardReview, readNativeBugbotCommentProgressReview } from '../github_bugbot_status_card_observation';

const repositoryUrl = 'https://github.com/vypdev/copilot';
const runUrl = repositoryUrl + '/actions/runs/23/attempts/2';
const source = { repositoryId: 19, pullNumber: 11, base: 'a'.repeat(40), baseRef: 'b'.repeat(40),
    head: 'c'.repeat(40), policy: 'd'.repeat(64) };
const wakeup = { source, runId: 23, attempt: 2, dryRun: false };
const run = {
    id: 23, run_attempt: 2, path: nativeBugbotAnalysisPath, event: 'pull_request', status: 'in_progress',
    repository: { id: 19 }, head_repository: { id: 19 },
    pull_requests: [{ number: 11, head: { sha: source.head, repo: { id: 19 } },
        base: { sha: source.base, repo: { id: 19 } } }],
};
const externalId = ['bugbot', source.pullNumber, source.base, source.head, source.policy, 23, 2].join(':');
const observation = {
    stage: 'analyzing' as const, headSha: source.head, baseSha: source.base, baseRefSha: source.baseRef,
    pullNumber: source.pullNumber, elapsedMs: 5511, sequence: 3, observedAt: '2026-11-18T04:31:00.000Z',
};
const summary = buildBugbotProgressCheckMarker(observation, externalId);
const check = { id: 44, name: 'Copilot / Review', head_sha: source.head, external_id: externalId,
    details_url: runUrl, status: 'in_progress', app: { slug: 'github-actions' }, output: { summary } };

it('binds a completed actionable failure to the exact native Check and attempt', () => {
    const finding = buildBugbotActionableReviewMarker({ repositoryId: 19, pullNumber: 11,
        baseSha: source.base, runId: 23, attempt: 2 }, source.head, 2)!;
    const finalCheck = { ...check, status: 'completed', conclusion: 'failure', output: { summary: finding } };
    const complete = { ...run, status: 'completed', conclusion: 'failure' };
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl, complete,
        { total_count: 1, check_runs: [finalCheck] })).toBe(44);
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl,
        { ...complete, path: '.github/workflows/copilot_issue_comment.yml' },
        { total_count: 1, check_runs: [finalCheck] })).toBeUndefined();
    for (const other of [
        { ...finalCheck, conclusion: 'success' },
        { ...finalCheck, app: { slug: 'other-app' } },
        { ...finalCheck, output: { summary: summary! } },
        { ...finalCheck, output: { summary: buildBugbotActionableReviewMarker({ repositoryId: 19, pullNumber: 11,
            baseSha: source.base, runId: 23, attempt: 3 }, source.head, 2)! } },
    ]) {
        expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl, complete,
            { total_count: 1, check_runs: [other] })).toBeUndefined();
    }
});

it('binds a completed actionable issue-comment Review to its own exact Check', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', pull_requests: [] as typeof run.pull_requests };
    const finding = buildBugbotActionableReviewMarker({ repositoryId: 19, pullNumber: 11,
        baseSha: source.base, runId: 23, attempt: 2 }, source.head, 1)!;
    const failed = { ...check, status: 'completed', conclusion: 'failure', output: { summary: finding } };
    const inventory = { total_count: 1, check_runs: [failed] };
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl, commentRun, inventory)).toBe(44);
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl,
        { ...commentRun, event: 'pull_request_review_comment' }, inventory)).toBeUndefined();
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl,
        { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml',
            event: 'pull_request_review_comment' }, inventory)).toBeUndefined();
    expect(readNativeBugbotCompletedFindingCheckId(wakeup, repositoryUrl, commentRun,
        { total_count: 2, check_runs: [failed] })).toBeUndefined();
});

it('loads the exact current native check with the matching workflow and repository', () => {
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, run, { total_count: 1, check_runs: [check] }))
        .toEqual({ state: 'active', runId: 23, attempt: 2, runUrl, checkDetails: summary, checkRunId: 44 });
});

it.each([
    { app: { slug: 'other-app' } }, { details_url: runUrl + '0' }, { external_id: externalId + '0' },
    { output: { summary: buildBugbotProgressCheckMarker({ ...observation, baseRefSha: source.base }, externalId) } },
])('rejects foreign or mismatched check provenance', override => {
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, run,
        { total_count: 1, check_runs: [{ ...check, ...override }] })).toBeUndefined();
});

it('fails closed when the attempt has advanced or the list is incomplete or ambiguous', () => {
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, { ...run, run_attempt: 3 },
        { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, run,
        { total_count: 2, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, run,
        { total_count: 2, check_runs: [check, { ...check, id: 45 }] })).toBeUndefined();
});

it('preserves a last authenticated observation from the native check details after failure', () => {
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, { ...run, status: 'completed', conclusion: 'cancelled' },
        { total_count: 1, check_runs: [{ ...check, status: 'completed', output: { text: summary },
            details_url: repositoryUrl + '/runs/' + check.id }] }))
        .toEqual({ state: 'interrupted', runId: 23, attempt: 2, runUrl, checkDetails: summary, checkRunId: 44 });
});

it('binds a comment recheck to its own Check ID and rejects an unrelated PR association', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml', event: 'issue_comment',
        pull_requests: [] as typeof run.pull_requests };
    expect(readNativeBugbotSourceReviewCheckId(wakeup, repositoryUrl, commentRun,
        { total_count: 1, check_runs: [check] })).toBe(44);
    expect(readNativeBugbotSourceReviewCheckId(wakeup, repositoryUrl, { ...commentRun,
        pull_requests: [{ ...run.pull_requests[0], number: 12 }] },
    { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotSourceReviewCheckId(wakeup, repositoryUrl, { ...commentRun,
        path: '.github/workflows/unknown.yml', event: undefined },
    { total_count: 1, check_runs: [check] })).toBeUndefined();
});

it('binds live comment progress to its own exact Review Check and attempt', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', pull_requests: [] as typeof run.pull_requests };
    expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
        { total_count: 1, check_runs: [check] }))
        .toEqual({ state: 'active', runId: 23, attempt: 2, runUrl, checkDetails: summary, checkRunId: 44 });
});

it('treats a terminal clean comment observation as obsolete optional progress', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', pull_requests: [] as typeof run.pull_requests };
    const finished = buildBugbotProgressCheckMarker({ ...observation, stage: 'finished' as const,
        outcome: 'no-findings' as const }, externalId);
    expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
        { total_count: 1, check_runs: [{ ...check, output: { summary: finished } }] })).toBe('obsolete');
    expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
        { total_count: 1, check_runs: [{ ...check, status: 'completed' }] })).toBe('obsolete');
});

it('retains the exact failed recheck observation as interrupted progress', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', pull_requests: [] as typeof run.pull_requests };
    const failed = buildBugbotProgressCheckMarker({ ...observation, stage: 'finished' as const,
        outcome: 'failed' as const }, externalId);
    expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
        { total_count: 1, check_runs: [{ ...check, output: { summary: failed } }] }))
        .toEqual({ state: 'interrupted', runId: 23, attempt: 2, runUrl, checkDetails: failed, checkRunId: 44 });
});

it('rejects a foreign or incomplete comment progress Check instead of borrowing native evidence', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', pull_requests: [] as typeof run.pull_requests };
    for (const foreign of [
        { ...check, external_id: externalId + ':other' },
        { ...check, app: { slug: 'other-app' } },
        { ...check, output: { summary: buildBugbotProgressCheckMarker({ ...observation,
            baseRefSha: source.base }, externalId) } },
    ]) {
        expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
            { total_count: 1, check_runs: [foreign] })).toBeUndefined();
    }
    expect(readNativeBugbotCommentProgressReview(wakeup, repositoryUrl, commentRun,
        { total_count: 2, check_runs: [check] })).toBeUndefined();
});

it('requires a native PR association for live review and never presents a comment run as native', () => {
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, { ...run, pull_requests: [] },
        { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, { ...run, pull_requests: undefined },
        { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, { ...run, path: undefined },
        { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotSourceReviewCheckId(wakeup, repositoryUrl, { ...run, path: undefined },
        { total_count: 1, check_runs: [check] })).toBeUndefined();
    expect(readNativeBugbotStatusCardReview(wakeup, repositoryUrl, {
        ...run, path: '.github/workflows/copilot_issue_comment.yml', event: 'issue_comment', pull_requests: [],
    }, { total_count: 1, check_runs: [check] })).toBeUndefined();
});
