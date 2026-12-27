import { matchesGuardedHumanRosterSnapshot, parseGuardedHumanRosterSnapshot } from '../guarded_human_roster_snapshot';
import { hasGuardedStrictUpToDateRule } from '../guarded_stale_approval_rule';
import { readFileSync } from 'node:fs';

const snapshot = (ids: unknown) => JSON.stringify({ humanActorIds: ids,
    kind: 'guarded-human-roster', schemaVersion: 1 });

describe('protected guarded human roster snapshot', () => {
    it('keeps the SDK target-branch snapshot parseable', () => {
        const installed = readFileSync('.copilot/guarded-human-roster.json', 'utf8');
        expect(parseGuardedHumanRosterSnapshot(installed)?.size).toBeGreaterThan(0);
    });
    it('matches membership independent of order', () => {
        const ids = parseGuardedHumanRosterSnapshot(snapshot([24, 31]));
        expect(ids).toEqual(new Set([24, 31]));
        expect(matchesGuardedHumanRosterSnapshot(ids!, new Set([31, 24]))).toBe(true);
        expect(matchesGuardedHumanRosterSnapshot(ids!, new Set([24]))).toBe(false);
        expect(matchesGuardedHumanRosterSnapshot(ids!, new Set([24, 99]))).toBe(false);
    });

    it.each([[], [24, 24], [0], [-1], [1.5], ['24'], [Number.MAX_SAFE_INTEGER + 1]].map(ids => [ids]))(
        'rejects unsafe roster membership %j', ids => {
            expect(parseGuardedHumanRosterSnapshot(snapshot(ids))).toBeUndefined();
        });

    it('rejects unknown fields, wrong version and oversized policy', () => {
        expect(parseGuardedHumanRosterSnapshot('not-json')).toBeUndefined();
        for (const value of [null, [], 'roster', 24]) {
            expect(parseGuardedHumanRosterSnapshot(JSON.stringify(value))).toBeUndefined();
        }
        expect(parseGuardedHumanRosterSnapshot(JSON.stringify({ humanActorIds: [24],
            kind: 'guarded-human-roster', schemaVersion: 2 }))).toBeUndefined();
        expect(parseGuardedHumanRosterSnapshot(JSON.stringify({ humanActorIds: [24],
            kind: 'guarded-human-roster', schemaVersion: 1, override: true }))).toBeUndefined();
        expect(parseGuardedHumanRosterSnapshot(' '.repeat(4097))).toBeUndefined();
    });
});

describe('strict base updates for roster revocation', () => {
    const rule = { type: 'required_status_checks', parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [{ context: 'CI Check' }],
    } };
    it('accepts a strict required status rule', () => {
        expect(hasGuardedStrictUpToDateRule([rule])).toBe(true);
    });
    it.each([undefined, [], [{ ...rule, parameters: { ...rule.parameters, strict_required_status_checks_policy: false } }],
        [{ ...rule, parameters: { ...rule.parameters, required_status_checks: [] } }], [null]].map(rules => [rules]))(
        'rejects absent or loose merge protection: %j', rules => {
            expect(hasGuardedStrictUpToDateRule(rules)).toBe(false);
        });
});
