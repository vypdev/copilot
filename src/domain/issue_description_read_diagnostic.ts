import { isGithubReadFailureReason, type GithubReadFailureReason } from './github_read_failure_reason';

/** Public facts for a failed GitHub description read. No provider text is admitted. */
export type IssueDescriptionReadReason = GithubReadFailureReason;

export interface IssueDescriptionReadDiagnostic {
    readonly operation: 'issues.get';
    readonly reason: IssueDescriptionReadReason;
    readonly permission: 'issues-read';
}

export function isIssueDescriptionReadDiagnostic(value: unknown): value is IssueDescriptionReadDiagnostic {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const facts = value as Record<string, unknown>;
    if (facts.operation !== 'issues.get' || facts.permission !== 'issues-read') return false;
    return isGithubReadFailureReason(facts.reason);
}
