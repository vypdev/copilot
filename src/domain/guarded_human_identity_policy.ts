/** Operator-attested GitHub account IDs. GitHub reports PAT-backed machine users as `User`. */
export function parseGuardedHumanIds(value: string | undefined): ReadonlySet<number> | undefined {
    if (!value || value.length > 4096) return undefined;
    const entries = value.split(',');
    if (entries.length > 100) return undefined;
    const ids = new Set<number>();
    for (const entry of entries) {
        const token = entry.trim();
        if (!/^[1-9][0-9]*$/u.test(token)) return undefined;
        const id = Number(token);
        if (!Number.isSafeInteger(id) || ids.has(id)) return undefined;
        ids.add(id);
    }
    return ids;
}
