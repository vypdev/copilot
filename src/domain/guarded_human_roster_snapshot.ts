import { parsePositiveSafeInteger } from './positive_integer_policy';

/** Protected target-branch policy. The Actions Variable is effective only when it matches this versioned snapshot. */
export const GUARDED_HUMAN_ROSTER_PATH = '.copilot/guarded-human-roster.json';

export function parseGuardedHumanRosterSnapshot(raw: string): ReadonlySet<number> | undefined {
    if (raw.length > 4096) return undefined;
    let value: unknown;
    try { value = JSON.parse(raw); } catch { return undefined; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const record = value as Record<string, unknown>;
    if (Object.keys(record).sort().join(',') !== 'humanActorIds,kind,schemaVersion'
        || record.kind !== 'guarded-human-roster' || record.schemaVersion !== 1
        || !Array.isArray(record.humanActorIds) || record.humanActorIds.length === 0
        || record.humanActorIds.length > 100) return undefined;
    const ids = new Set<number>();
    for (const candidate of record.humanActorIds) {
        if (typeof candidate !== 'number') return undefined;
        const id = parsePositiveSafeInteger(candidate);
        if (!id || ids.has(id)) return undefined;
        ids.add(id);
    }
    return ids;
}

export function matchesGuardedHumanRosterSnapshot(snapshot: ReadonlySet<number>, runtime: ReadonlySet<number>): boolean {
    return snapshot.size === runtime.size && [...snapshot].every(id => runtime.has(id));
}
