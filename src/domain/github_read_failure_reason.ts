/** Bounded provider facts for read-only GitHub operations. */
export type GithubReadFailureReason = `http-${number}`
    | 'transport-timeout' | 'transport-reset' | 'transport-dns' | 'transport-refused' | 'no-http-status';

export function isGithubReadFailureReason(value: unknown): value is GithubReadFailureReason {
    return typeof value === 'string'
        && (['transport-timeout', 'transport-reset', 'transport-dns', 'transport-refused', 'no-http-status'].includes(value)
            || /^http-[1-5]\d\d$/u.test(value));
}
