/** Public facts for a failed GitHub description read. No provider text is admitted. */
export type IssueDescriptionReadReason = `http-${number}`
    | 'transport-timeout' | 'transport-reset' | 'transport-dns' | 'transport-refused' | 'no-http-status';

export interface IssueDescriptionReadDiagnostic {
    readonly operation: 'issues.get';
    readonly reason: IssueDescriptionReadReason;
    readonly permission: 'issues-read';
}

export function isIssueDescriptionReadDiagnostic(value: unknown): value is IssueDescriptionReadDiagnostic {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const facts = value as Record<string, unknown>;
    if (facts.operation !== 'issues.get' || facts.permission !== 'issues-read') return false;
    if (typeof facts.reason !== 'string') return false;
    if (['transport-timeout', 'transport-reset', 'transport-dns', 'transport-refused', 'no-http-status']
        .includes(facts.reason)) return true;
    return facts.reason.length === 8 && /^http-[1-5]\d\d$/u.test(facts.reason);
}
