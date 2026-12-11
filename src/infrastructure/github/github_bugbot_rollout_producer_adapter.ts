import * as github from '@actions/github';
import { selectBugbotRolloutProducer, type BugbotRolloutProducerRun } from '../../application/policies/bugbot_rollout_producer_selection';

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
