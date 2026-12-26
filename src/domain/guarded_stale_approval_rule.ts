function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}

/** Check branch enforcement, not the identity of anyone who approved a PR. */
export function hasGuardedStaleApprovalRule(effectiveRules: unknown): boolean {
    if (!Array.isArray(effectiveRules)) return false;
    return effectiveRules.some(rule => {
        const item = record(rule);
        if (item?.type !== 'pull_request') return false;
        const parameters = record(item.parameters);
        const count = parameters?.required_approving_review_count;
        return parameters?.dismiss_stale_reviews_on_push === true
            && typeof count === 'number' && Number.isSafeInteger(count) && count >= 1 && count <= 10;
    });
}
