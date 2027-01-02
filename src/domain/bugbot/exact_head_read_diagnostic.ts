import { isGithubReadFailureReason, type GithubReadFailureReason } from '../github_read_failure_reason';

/** Closed public facts for the read-only canonical PR lookup. */
export interface BugbotExactHeadReadDiagnostic {
    readonly operation: 'pulls.list';
    readonly reason: GithubReadFailureReason;
    readonly permission: 'pull-requests-read';
}

export function isBugbotExactHeadReadDiagnostic(value: unknown): value is BugbotExactHeadReadDiagnostic {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const facts = value as Record<string, unknown>;
    return facts.operation === 'pulls.list'
        && facts.permission === 'pull-requests-read'
        && isGithubReadFailureReason(facts.reason);
}
