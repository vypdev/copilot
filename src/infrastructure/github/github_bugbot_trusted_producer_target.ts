import * as github from '@actions/github';
import { selectTrustedProducerTarget, type TrustedProducerPull, type TrustedProducerSourceRun,
    type TrustedProducerTarget } from '../../application/policies/bugbot_trusted_producer_target_policy';

/** GitHub DTOs end here. An upstream PR workflow is only an authenticated wakeup. */
export async function readTrustedProducerTarget(
    token: string,
    source: { readonly owner: string; readonly repo: string; readonly repositoryId: number;
        readonly runId: number; readonly attempt: number },
): Promise<TrustedProducerTarget | undefined> {
    const client = github.getOctokit(token);
    const response = await client.rest.actions.getWorkflowRun({ owner: source.owner, repo: source.repo, run_id: source.runId });
    const native = response.data;
    const run: TrustedProducerSourceRun = {
        id: native.id, attempt: native.run_attempt ?? 0, workflowId: native.workflow_id,
        path: native.path, event: native.event, status: native.status ?? '', conclusion: native.conclusion,
        repositoryId: native.repository?.id ?? 0, headRepositoryId: native.head_repository?.id ?? 0,
        headSha: native.head_sha, headBranch: native.head_branch ?? '',
        pullNumbers: native.pull_requests?.map(pull => pull.number) ?? [],
    };
    const candidates: number[] = [];
    if (run.pullNumbers.length === 1) candidates.push(run.pullNumbers[0]);
    else if (run.pullNumbers.length === 0) {
        let scanned = 0;
        for await (const page of client.paginate.iterator(client.rest.pulls.list, {
            owner: source.owner, repo: source.repo, state: 'open', per_page: 100,
        })) {
            for (const pull of page.data) {
                if (++scanned > 3000) return undefined;
                if (pull.head.sha === run.headSha && pull.head.ref === run.headBranch
                    && pull.head.repo?.id === source.repositoryId
                    && pull.base.repo?.id === source.repositoryId) candidates.push(pull.number);
            }
            if (candidates.length > 1) return undefined;
        }
    }
    if (candidates.length !== 1) return undefined;
    const pull = (await client.rest.pulls.get({ owner: source.owner, repo: source.repo,
        pull_number: candidates[0] })).data;
    const current: TrustedProducerPull = {
        number: pull.number, state: pull.state,
        headRepositoryId: pull.head.repo?.id ?? 0, baseRepositoryId: pull.base.repo?.id ?? 0,
        headSha: pull.head.sha, baseSha: pull.base.sha, headRef: pull.head.ref,
    };
    return selectTrustedProducerTarget(source.repositoryId, source.runId, source.attempt, run, [current]);
}
