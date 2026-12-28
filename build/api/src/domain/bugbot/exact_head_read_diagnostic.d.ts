import { type GithubReadFailureReason } from '../github_read_failure_reason';
/** Closed public facts for the read-only canonical PR lookup. */
export interface BugbotExactHeadReadDiagnostic {
    readonly operation: 'pulls.list';
    readonly reason: GithubReadFailureReason;
    readonly permission: 'pull-requests-read';
}
export declare function isBugbotExactHeadReadDiagnostic(value: unknown): value is BugbotExactHeadReadDiagnostic;
