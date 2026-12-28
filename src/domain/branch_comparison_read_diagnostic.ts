import { isGithubReadFailureReason, type GithubReadFailureReason } from './github_read_failure_reason';

/** No branch names, provider response text, or credentials cross this boundary. */
export interface BranchComparisonReadDiagnostic {
    readonly operation: 'repos.compareCommits';
    readonly reason: GithubReadFailureReason;
    readonly permission: 'contents-read';
}

export function isBranchComparisonReadDiagnostic(value: unknown): value is BranchComparisonReadDiagnostic {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const facts = value as Record<string, unknown>;
    return facts.operation === 'repos.compareCommits'
        && facts.permission === 'contents-read'
        && isGithubReadFailureReason(facts.reason);
}
