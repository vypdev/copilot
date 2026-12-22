export function githubUsersMatch(left: string, right: string): boolean {
    const normalizedLeft = left.trim().toLocaleLowerCase('en-US');
    const normalizedRight = right.trim().toLocaleLowerCase('en-US');
    return normalizedLeft.length > 0 && normalizedLeft === normalizedRight;
}

/** GitHub user login accepted by the guarded workflow's identity lookup. */
export function isValidGithubLogin(value: string): boolean {
    const login = value.trim();
    return login.length <= 39 && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u.test(login);
}
