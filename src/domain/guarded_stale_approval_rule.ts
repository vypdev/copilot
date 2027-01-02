function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}

/** Check branch enforcement, not the identity of anyone who approved a PR. */
export function hasGuardedStaleApprovalRule(effectiveRules: unknown): boolean {
    return guardedRequiredApprovalCount(effectiveRules) !== undefined;
}

/** The most restrictive effective PR rule sets the approval floor for a human-only gate. */
export function guardedRequiredApprovalCount(effectiveRules: unknown): number | undefined {
    if (!Array.isArray(effectiveRules)) return undefined;
    const reviews = effectiveRules.filter(rule => record(rule)?.type === 'pull_request');
    if (reviews.length === 0) return undefined;
    const counts = reviews.map(rule => {
        const item = record(rule);
        const parameters = record(item?.parameters);
        const count = parameters?.required_approving_review_count;
        return parameters?.dismiss_stale_reviews_on_push === true
            && typeof count === 'number' && Number.isSafeInteger(count) && count >= 1 && count <= 10
            ? count : undefined;
    });
    return counts.every((count): count is number => count !== undefined)
        ? Math.max(...counts) : undefined;
}

/** A base-branch roster change must make existing PR heads stale before merge. */
export function hasGuardedStrictUpToDateRule(effectiveRules: unknown): boolean {
    if (!Array.isArray(effectiveRules)) return false;
    return effectiveRules.some(rule => {
        const item = record(rule);
        const parameters = record(item?.parameters);
        return item?.type === 'required_status_checks'
            && parameters?.strict_required_status_checks_policy === true
            && Array.isArray(parameters.required_status_checks)
            && parameters.required_status_checks.length > 0;
    });
}
