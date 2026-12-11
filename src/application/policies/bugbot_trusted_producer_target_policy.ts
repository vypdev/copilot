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
        || run.path !== '.github/workflows/copilot_pull_request.yml' || run.event !== 'pull_request'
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
