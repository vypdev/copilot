export function githubUsersMatch(left: string, right: string): boolean {
    const normalizedLeft = left.trim().toLocaleLowerCase('en-US');
    const normalizedRight = right.trim().toLocaleLowerCase('en-US');
    return normalizedLeft.length > 0 && normalizedLeft === normalizedRight;
}

/** GitHub user login accepted by the guarded workflow's identity lookup. */
export function isValidGithubLogin(value: string): boolean {
    return /^[a-z\d][a-z\d-]{0,38}$/iu.test(value.trim());
}
