import { type GithubReadFailureReason } from './github_read_failure_reason';
/** No branch names, provider response text, or credentials cross this boundary. */
export interface BranchComparisonReadDiagnostic {
    readonly operation: 'repos.compareCommits';
    readonly reason: GithubReadFailureReason;
    readonly permission: 'contents-read';
}
export declare function isBranchComparisonReadDiagnostic(value: unknown): value is BranchComparisonReadDiagnostic;
