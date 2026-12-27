import { sourceSnapshotFixtureGitFailure } from './source_snapshot_fixture';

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
