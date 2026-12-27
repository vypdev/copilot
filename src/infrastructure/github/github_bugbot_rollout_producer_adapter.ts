import * as github from '@actions/github';
import { selectBugbotRolloutProducer, type BugbotRolloutProducerRun } from '../../application/policies/bugbot_rollout_producer_selection';
import { isTrustedProducerWorkflowPath } from '../../application/policies/bugbot_trusted_producer_target_policy';

const sha = /^[a-f0-9]{40}$/u;

/** GitHub DTOs stop here; policy sees only authenticated, bounded run facts. */
export async function readCurrentBugbotRolloutProducer(
    token: string,
    target: { readonly owner: string; readonly repo: string; readonly repositoryId: number;
        readonly pullNumber: number; readonly workflowId: number },
): Promise<{ readonly workflowId: number; readonly checkSuiteId: number } | undefined> {
    const client = github.getOctokit(token);
    const pull = (await client.rest.pulls.get({ owner: target.owner, repo: target.repo,
        pull_number: target.pullNumber })).data;
    if (pull.head.repo?.id !== target.repositoryId || pull.base.repo?.id !== target.repositoryId
        || !sha.test(pull.head.sha)) return undefined;
    const mergeSha = sha.test(pull.merge_commit_sha ?? '') ? pull.merge_commit_sha! : undefined;
    const revisions = [...new Set([pull.head.sha, mergeSha].filter((value): value is string => Boolean(value)))];
    const responses = await Promise.all(revisions.map(head_sha => client.rest.actions.listWorkflowRuns({
        owner: target.owner, repo: target.repo, workflow_id: target.workflowId,
        head_sha, per_page: 100,
    })));
    const runs: BugbotRolloutProducerRun[] = responses.flatMap(response => response.data.workflow_runs.map(run => ({
        id: run.id, workflowId: run.workflow_id, checkSuiteId: run.check_suite_id ?? 0,
        headRepositoryId: run.head_repository?.id ?? 0, headSha: run.head_sha,
        attempt: run.run_attempt ?? 0, status: run.status ?? '', conclusion: run.conclusion,
        pullNumbers: run.pull_requests?.map(pr => pr.number) ?? [],
    })));
    return selectBugbotRolloutProducer({ repositoryId: target.repositoryId, pullNumber: target.pullNumber,
        workflowId: target.workflowId, headSha: pull.head.sha,
        ...(mergeSha ? { testedMergeSha: mergeSha } : {}) }, runs);
}

export interface ExactTrustedBugbotProducerRun {
    readonly workflowId: number;
    readonly checkSuiteId: number;
    readonly runId: number;
    readonly attempt: number;
    readonly defaultSha: string;
    readonly sourceSha: string;
}

/** Read the completed wakeup itself and reject a newer attempt for the same source revision. */
export async function readExactTrustedBugbotRolloutProducer(
    token: string,
    target: { readonly owner: string; readonly repo: string; readonly repositoryId: number;
        readonly pullNumber: number; readonly workflowId: number; readonly runId: number;
        readonly attempt: number; readonly defaultBranch: string; readonly defaultSha: string;
        readonly sourceSha: string },
): Promise<ExactTrustedBugbotProducerRun | undefined> {
    if (![target.repositoryId, target.pullNumber, target.workflowId, target.runId, target.attempt]
        .every(value => Number.isSafeInteger(value) && value > 0)
        || !sha.test(target.defaultSha) || !sha.test(target.sourceSha)) return undefined;
    const client = github.getOctokit(token);
    const [runResponse, pullResponse] = await Promise.all([
        client.rest.actions.getWorkflowRun({ owner: target.owner, repo: target.repo, run_id: target.runId }),
        client.rest.pulls.get({ owner: target.owner, repo: target.repo, pull_number: target.pullNumber }),
    ]);
    const run = runResponse.data;
    const pull = pullResponse.data;
    if (run.id !== target.runId || run.run_attempt !== target.attempt
        || run.workflow_id !== target.workflowId || run.event !== 'workflow_run'
        || !isTrustedProducerWorkflowPath(run.path, target.defaultBranch)
        || run.head_repository?.id !== target.repositoryId
        || run.repository?.id !== target.repositoryId
        || run.head_branch !== target.defaultBranch || run.head_sha !== target.defaultSha
        || run.display_title !== `Copilot verification · ${target.sourceSha}`
        || run.status !== 'completed' || run.conclusion !== 'success'
        || !Number.isSafeInteger(run.check_suite_id) || !run.check_suite_id || run.check_suite_id <= 0
        || pull.state !== 'open' || pull.number !== target.pullNumber
        || pull.head.repo?.id !== target.repositoryId || pull.base.repo?.id !== target.repositoryId
        || pull.head.sha !== target.sourceSha) return undefined;
    // The authenticated run is the lower time bound. Historical workflow runs
    // cannot supersede it, and GitHub's created filter keeps them out of the scan.
    const createdAt = run.created_at;
    if (typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(createdAt)
        || !Number.isFinite(Date.parse(createdAt))) return undefined;
    const request = { owner: target.owner, repo: target.repo, workflow_id: target.workflowId,
        created: `>=${createdAt}`, per_page: 100 };
    const first = (await client.rest.actions.listWorkflowRuns({ ...request, page: 1 })).data;
    // GitHub caps filtered searches at 1,000 results. A larger window cannot
    // prove that no newer matching run was omitted, so it remains unavailable.
    if (!Number.isSafeInteger(first.total_count) || first.total_count < 1 || first.total_count > 1000) return undefined;
    let seen = false;
    let scanned = 0;
    const pages = Math.ceil(first.total_count / 100);
    for (let page = 1; page <= pages; page++) {
        const candidates = page === 1 ? first.workflow_runs
            : (await client.rest.actions.listWorkflowRuns({ ...request, page })).data.workflow_runs;
        if (!Array.isArray(candidates) || candidates.length > 100) return undefined;
        for (const candidate of candidates) {
            if (++scanned > 1000) return undefined;
            if (candidate.display_title !== run.display_title) continue;
            if (candidate.id > run.id || (candidate.id === run.id && (candidate.run_attempt ?? 0) > target.attempt)) return undefined;
            if (candidate.id === run.id && candidate.run_attempt === target.attempt) seen = true;
        }
    }
    if (!seen || scanned !== first.total_count) return undefined;
    return Object.freeze({ workflowId: run.workflow_id, checkSuiteId: run.check_suite_id,
        runId: run.id, attempt: target.attempt, defaultSha: run.head_sha, sourceSha: target.sourceSha });
}
