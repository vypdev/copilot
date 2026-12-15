import { sourceSnapshotFixtureGitFailure } from './source_snapshot_fixture';

describe('source snapshot fixture Git diagnostics', () => {
    it('names a timed-out Git phase without retaining a circular process error or arguments', () => {
        const cause = Object.assign(new Error('fixture-private-value'), { code: 'ETIMEDOUT' }) as Error & { error?: unknown };
        cause.error = cause;

        const safe = sourceSnapshotFixtureGitFailure(['repack', '-ad', 'fixture-private-value'], cause);

        expect(safe.message).toBe('Source snapshot fixture Git repack timed out after 15 seconds.');
        expect(safe.message).not.toContain('fixture-private-value');
        expect(safe).not.toHaveProperty('cause');
        expect(() => JSON.stringify(safe)).not.toThrow();
    });

    it('reports a bounded exit status while masking Git configuration values', () => {
        const safe = sourceSnapshotFixtureGitFailure(
            ['-c', 'core.hooksPath=fixture-private-value', 'config', 'remote.origin.url', 'fixture-private-value'],
            { status: 128, message: 'fixture-private-value' },
        );

        expect(safe.message).toBe('Source snapshot fixture Git config failed (exit 128).');
        expect(safe.message).not.toContain('fixture-private-value');
    });
});
