import { type GithubReadFailureReason } from './github_read_failure_reason';
/** Public facts for a failed GitHub description read. No provider text is admitted. */
export type IssueDescriptionReadReason = GithubReadFailureReason;
export interface IssueDescriptionReadDiagnostic {
    readonly operation: 'issues.get';
    readonly reason: IssueDescriptionReadReason;
    readonly permission: 'issues-read';
}
export declare function isIssueDescriptionReadDiagnostic(value: unknown): value is IssueDescriptionReadDiagnostic;
