export interface BugbotRolloutProducerRun {
    readonly id: number;
    readonly workflowId: number;
    readonly checkSuiteId: number;
    readonly headRepositoryId: number;
    readonly headSha: string;
    readonly attempt: number;
    readonly status: string;
    readonly conclusion: string | null;
    readonly pullNumbers: readonly number[];
}

export interface BugbotRolloutProducerScope {
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly workflowId: number;
    readonly headSha: string;
    readonly testedMergeSha?: string;
}

const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const sha = /^[a-f0-9]{40}$/u;

/** Use only an authenticated source-repository run for the same PR and revision. */
export function selectBugbotRolloutProducer(
    scope: BugbotRolloutProducerScope,
    runs: readonly BugbotRolloutProducerRun[],
): { readonly workflowId: number; readonly checkSuiteId: number } | undefined {
    if (!positive(scope.repositoryId) || !positive(scope.pullNumber) || !positive(scope.workflowId)
        || !sha.test(scope.headSha) || (scope.testedMergeSha && !sha.test(scope.testedMergeSha))) return undefined;
    const matching = runs.filter(run => run.workflowId === scope.workflowId
        && run.headRepositoryId === scope.repositoryId
        && (run.headSha === scope.headSha || run.headSha === scope.testedMergeSha)
        && run.pullNumbers.includes(scope.pullNumber))
        .sort((left, right) => right.id - left.id || right.attempt - left.attempt);
    const latest = matching[0];
    if (!latest || !positive(latest.id) || !positive(latest.checkSuiteId) || !positive(latest.attempt)
        || latest.status !== 'completed' || latest.conclusion !== 'success'
        || (matching[1]?.id === latest.id && matching[1].attempt === latest.attempt)) return undefined;
    return Object.freeze({ workflowId: latest.workflowId, checkSuiteId: latest.checkSuiteId });
}
