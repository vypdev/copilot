import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupSourceSnapshotFixtureDirectory, sourceSnapshotFixtureGitFailure } from './source_snapshot_fixture';
import { summarizeSourceSnapshotFixtureHost } from './source_snapshot_fixture_host_diagnostics';

describe('source snapshot fixture cleanup', () => {
    it('allows a bounded retry for a transient ENOTEMPTY and removes the real tree', () => {
        const directory = mkdtempSync(join(tmpdir(), 'copilot-source-cleanup-'));
        writeFileSync(join(directory, 'fixture.txt'), 'fixture');
        let attempts = 0;
        const transient = Object.assign(new Error('Directory not empty'), { code: 'ENOTEMPTY' });
        const remove: typeof rmSync = (path, options) => {
            for (let retry = 0; retry <= (options?.maxRetries ?? 0); retry++) {
                attempts++;
                if (retry === 0) continue; // Deterministic first-attempt ENOTEMPTY in the filesystem adapter.
                rmSync(path, options);
                return;
            }
            throw transient;
        };

        try {
            cleanupSourceSnapshotFixtureDirectory(directory, remove);
            expect(attempts).toBe(2);
            expect(existsSync(directory)).toBe(false);
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('propagates a persistent ENOTEMPTY after the bounded native retry budget', () => {
        const persistent = Object.assign(new Error('Directory not empty'), { code: 'ENOTEMPTY' });
        let attempts = 0;
        const remove: typeof rmSync = (_path, options) => {
            for (let retry = 0; retry <= (options?.maxRetries ?? 0); retry++) attempts++;
            throw persistent;
        };

        expect(() => cleanupSourceSnapshotFixtureDirectory('fixture', remove)).toThrow(persistent);
        expect(attempts).toBe(5);
    });

    it('does not swallow an unrelated removal error', () => {
        const denied = Object.assign(new Error('Permission denied'), { code: 'EACCES' });
        const remove: typeof rmSync = () => { throw denied; };

        expect(() => cleanupSourceSnapshotFixtureDirectory('fixture', remove)).toThrow(denied);
    });
});

describe('source snapshot fixture Git diagnostics', () => {
    it('names a timed-out Git phase without retaining a circular process error or arguments', () => {
        const cause = Object.assign(new Error('fixture-private-value'), { code: 'ETIMEDOUT' }) as Error & { error?: unknown };
        cause.error = cause;

        const safe = sourceSnapshotFixtureGitFailure(['repack', '-ad', 'fixture-private-value'], cause);

        expect(safe.message).toBe('Source snapshot fixture Git repack timed out after 45 seconds.');
        expect(safe.message).not.toContain('fixture-private-value');
        expect(safe).not.toHaveProperty('cause');
        expect(() => JSON.stringify(safe)).not.toThrow();
    });

    it('retains the shorter budget and safe phase for ordinary fixture Git operations', () => {
        const safe = sourceSnapshotFixtureGitFailure(['config', 'remote.private-value'], { code: 'ETIMEDOUT', message: 'private-value' });
        expect(safe.message).toBe('Source snapshot fixture Git config timed out after 15 seconds.');
        expect(safe.message).not.toContain('private-value');
    });

    it('reports bounded init timing and host categories without retaining subprocess output', () => {
        const cause = { code: 'ETIMEDOUT', message: 'fixture-private-value', stdout: 'fixture-private-value' };
        const safe = sourceSnapshotFixtureGitFailure(['init', 'fixture-private-value'], cause, {
            elapsedMs: 15_643.7,
            host: { cpuIdle: 'high', memoryAvailable: 'ample', swapOccupancy: 'occupied', ioPressure: 'low' },
        });
        expect(safe.message).toBe('Source snapshot fixture Git init timed out after 15 seconds '
            + '(observed 15.644 seconds; host cpu-idle=high, memory-available=ample, swap-occupancy=occupied, io-pressure=low).');
        expect(safe.message).not.toContain('fixture-private-value');
        expect(safe).not.toHaveProperty('cause');
    });

    it('treats missing or invalid host samples as unavailable without inferring a resource cause', () => {
        const missing = { cpuIdle: null, cpuTotal: null, memoryAvailableRatio: null, swapUsedRatio: null, ioSomeAvg10: null };
        expect(summarizeSourceSnapshotFixtureHost(missing, missing)).toEqual({
            cpuIdle: 'unavailable', memoryAvailable: 'unavailable', swapOccupancy: 'unavailable', ioPressure: 'unavailable',
        });
        const before = { ...missing, cpuIdle: 100, cpuTotal: 200 };
        const after = { ...missing, cpuIdle: 180, cpuTotal: 300, memoryAvailableRatio: 0.4, swapUsedRatio: 0.86, ioSomeAvg10: 0.05 };
        expect(summarizeSourceSnapshotFixtureHost(before, after)).toEqual({
            cpuIdle: 'high', memoryAvailable: 'ample', swapOccupancy: 'occupied', ioPressure: 'low',
        });
    });

    it('reports a bounded exit status while masking Git configuration values', () => {
        const safe = sourceSnapshotFixtureGitFailure(
            ['-c', 'core.hooksPath=fixture-private-value', 'config', 'remote.origin.url', 'fixture-private-value'],
            { status: 128, message: 'fixture-private-value' },
        );

        expect(safe.message).toBe('Source snapshot fixture Git config failed (exit 128).');
        expect(safe.message).not.toContain('fixture-private-value');
    });

    it.each([
        ['remote', ['remote', 'add', 'origin', 'fixture-private-value']],
        ['push', ['push', 'origin', 'fixture-private-value']],
        ['ls-remote', ['ls-remote', '--heads', 'origin', 'fixture-private-value']],
    ] as const)('names the gate fixture %s phase without exposing arguments', (operation, args) => {
        const safe = sourceSnapshotFixtureGitFailure(args, { status: 128, message: 'fixture-private-value' });
        expect(safe.message).toBe(`Source snapshot fixture Git ${operation} failed (exit 128).`);
        expect(safe.message).not.toContain('fixture-private-value');
    });

    it('does not echo an unreviewed Git operation', () => {
        const safe = sourceSnapshotFixtureGitFailure(['fixture-private-value'], { status: 1 });
        expect(safe.message).toBe('Source snapshot fixture Git unknown failed (exit 1).');
    });
});
