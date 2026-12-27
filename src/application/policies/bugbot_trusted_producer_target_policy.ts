export interface TrustedProducerSourceRun {
    readonly id: number;
    readonly attempt: number;
    readonly workflowId: number;
    readonly path: string;
    readonly event: string;
    readonly status: string;
    readonly conclusion: string | null;
    readonly repositoryId: number;
    readonly headRepositoryId: number;
    readonly headSha: string;
    readonly headBranch: string;
    readonly pullNumbers: readonly number[];
}

export interface TrustedProducerPull {
    readonly number: number;
    readonly state: string;
    readonly headRepositoryId: number;
    readonly baseRepositoryId: number;
    readonly headSha: string;
    readonly baseSha: string;
    readonly headRef: string;
}

export interface TrustedProducerTarget {
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly headSha: string;
    readonly baseSha: string;
}

const sha = /^[a-f0-9]{40}$/u;
const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const sourceWorkflowPath = '.github/workflows/copilot_pull_request.yml';
const trustedWorkflowPath = '.github/workflows/copilot_bugbot_verification_producer.yml';

/** GitHub may report the workflow file alone or qualify it by its exact branch. */
export function isTrustedProducerWorkflowPath(path: string | undefined, defaultBranch: string): boolean {
    return path === trustedWorkflowPath || Boolean(defaultBranch && path === `${trustedWorkflowPath}@refs/heads/${defaultBranch}`);
}

function isSourceWorkflowPath(path: string, headBranch: string): boolean {
    return path === sourceWorkflowPath || Boolean(headBranch && path === `${sourceWorkflowPath}@refs/heads/${headBranch}`);
}

/** A candidate workflow is a wakeup only; current PR facts come from authenticated GitHub reads. */
export function selectTrustedProducerTarget(
    repositoryId: number,
    eventRunId: number,
    eventAttempt: number,
    run: TrustedProducerSourceRun,
    pulls: readonly TrustedProducerPull[],
): TrustedProducerTarget | undefined {
    if (!positive(repositoryId) || !positive(eventRunId) || !positive(eventAttempt)
        || run.id !== eventRunId || run.attempt !== eventAttempt || !positive(run.workflowId)
        || !isSourceWorkflowPath(run.path, run.headBranch) || run.event !== 'pull_request'
        || run.status !== 'completed' || !['success', 'failure'].includes(run.conclusion ?? '')
        || run.repositoryId !== repositoryId || run.headRepositoryId !== repositoryId
        || !sha.test(run.headSha) || !run.headBranch) return undefined;
    const matches = pulls.filter(pull => positive(pull.number) && pull.state === 'open'
        && pull.headRepositoryId === repositoryId && pull.baseRepositoryId === repositoryId
        && pull.headSha === run.headSha && sha.test(pull.baseSha)
        && pull.headRef === run.headBranch
        && (run.pullNumbers.length === 0 || run.pullNumbers.includes(pull.number)));
    if (matches.length !== 1 || (run.pullNumbers.length > 0
        && (run.pullNumbers.length !== 1 || run.pullNumbers[0] !== matches[0].number))) return undefined;
    return Object.freeze({ repositoryId, pullNumber: matches[0].number,
        headSha: matches[0].headSha, baseSha: matches[0].baseSha });
}
