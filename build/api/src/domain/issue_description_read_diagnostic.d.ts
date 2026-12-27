/** Public facts for a failed GitHub description read. No provider text is admitted. */
export type IssueDescriptionReadReason = `http-${number}` | 'transport-timeout' | 'transport-reset' | 'transport-dns' | 'transport-refused' | 'no-http-status';
export interface IssueDescriptionReadDiagnostic {
    readonly operation: 'issues.get';
    readonly reason: IssueDescriptionReadReason;
    readonly permission: 'issues-read';
}
export declare function isIssueDescriptionReadDiagnostic(value: unknown): value is IssueDescriptionReadDiagnostic;
