import { spawnSync } from 'node:child_process';

jest.mock('node:child_process', () => {
    const actual = jest.requireActual<typeof import('node:child_process')>('node:child_process');
    return { ...actual, spawnSync: jest.fn() };
});

const { git } = require('../shadow/git.cjs') as { git(repo: string, args: string[]): string };

const processResult = (error?: Error) => ({
    status: error ? null : 0, signal: error ? 'SIGTERM' : null, error,
    stdout: Buffer.from('ok\n'), stderr: Buffer.alloc(0), pid: 1,
    output: [null, Buffer.from('ok\n'), Buffer.alloc(0)],
}) as unknown as ReturnType<typeof spawnSync>;

beforeEach(() => {
    jest.mocked(spawnSync).mockReset().mockReturnValue(processResult());
});

it('allows owned bare scratch initialization under runner contention while retaining the short source-read bound', () => {
    expect(git('/owned-scratch', ['init', '--bare', '--quiet', '--template=', '--object-format=sha1'])).toBe('ok\n');
    expect(git('/owned-scratch', ['cat-file', 'blob', 'a'.repeat(40)])).toBe('ok\n');

    const calls = jest.mocked(spawnSync).mock.calls;
    expect(calls).toHaveLength(2);
    const initOptions = calls[0][2] as { timeout: number };
    const readOptions = calls[1][2] as { timeout: number };
    expect(initOptions.timeout).toBeGreaterThanOrEqual(12_000);
    expect(initOptions.timeout).toBeLessThanOrEqual(20_000);
    expect(readOptions.timeout).toBe(4_000);
});

it('does not widen the deadline for other Git initialization or retry a real timeout', () => {
    git('/owned-scratch', ['init', '--quiet']);
    expect((jest.mocked(spawnSync).mock.calls[0][2] as { timeout: number }).timeout).toBe(4_000);

    jest.mocked(spawnSync).mockClear().mockReturnValue(processResult(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })));
    expect(() => git('/owned-scratch', ['init', '--bare', '--quiet'])).toThrow('git-budget');
    expect(jest.mocked(spawnSync)).toHaveBeenCalledTimes(1);
});
