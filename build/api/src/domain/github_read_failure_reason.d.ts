/** Bounded provider facts for read-only GitHub operations. */
export type GithubReadFailureReason = `http-${number}` | 'transport-timeout' | 'transport-reset' | 'transport-dns' | 'transport-refused' | 'no-http-status';
export declare function isGithubReadFailureReason(value: unknown): value is GithubReadFailureReason;
