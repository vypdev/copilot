type ChildResult = { status: number | null; signal?: string | null; error?: Error };

function exerciseHook(results: ChildResult[], gitResult: { status: number; stdout: string } = { status: 0, stdout: 'GIT_DIR\n' }) {
  const calls: string[][] = [];
  const events: string[] = [];
  const messages: string[] = [];
  const exits: number[] = [];
  const pending = [gitResult, ...results];
  const spawnSync = (name: string, args: string[]) => {
    calls.push([name, ...args]);
    events.push(args.includes('build') ? 'spawn:build' : args.includes('test') ? 'spawn:tests' : args.includes('lint') ? 'spawn:lint' : 'spawn:git');
    const result = pending.shift();
    if (!result) throw new Error('Unexpected validation child');
    return result;
  };
  jest.doMock('child_process', () => ({ spawnSync }));
  jest.doMock('../../../scripts/git-hooks/release-stage-receipt.cjs', () => ({
    recordReleaseStage: (stage: string, result?: ChildResult) => events.push(`${stage}:${result ? result.status === 0 ? 'success' : 'failed' : 'start'}`),
  }));
  const exit = jest.spyOn(process, 'exit').mockImplementation((status) => {
    exits.push(typeof status === 'number' ? status : 0);
    throw new Error('hook exit');
  });
  try {
    const error = jest.spyOn(console, 'error').mockImplementation((message: string) => messages.push(message));
    try { jest.isolateModules(() => { require('../../../scripts/git-hooks/pre-commit.cjs'); }); }
    finally { error.mockRestore(); }
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'hook exit') throw error;
  } finally {
    exit.mockRestore();
    jest.dontMock('child_process');
    jest.dontMock('../../../scripts/git-hooks/release-stage-receipt.cjs');
  }
  return { calls, messages, exits, events };
}

describe('pre-commit validation child outcomes', () => {
  const ok = (): ChildResult => ({ status: 0 });

  it('release-prep-C06: records build before invoking its child', () => {
    const result = exerciseHook([ok(), ok(), ok()]);
    expect(result.exits).toEqual([]);
    expect(result.calls.map(([, ...args]) => args)).toEqual([
      ['rev-parse', '--local-env-vars'], ['run', 'build'], ['test'], ['run', 'lint'],
    ]);
    expect(result.events).toContain('build:start');
    expect(result.events).toContain('spawn:build');
    expect(result.events.indexOf('build:start')).toBeLessThan(result.events.indexOf('spawn:build'));
  });

  it('release-prep-C07: tests follow successful build and block lint on failure', () => {
    const result = exerciseHook([ok(), { status: null, signal: 'SIGTERM' }]);
    expect(result.exits).toEqual([1]);
    expect(result.calls).toHaveLength(3);
    expect(result.messages).toEqual([expect.stringContaining('terminated by SIGTERM during tests; commit blocked')]);
    expect(result.events).toContain('build:success');
    expect(result.events).toContain('tests:start');
    expect(result.events.indexOf('build:success')).toBeLessThan(result.events.indexOf('tests:start'));
    expect(result.events).not.toContain('lint:start');
  });

  it('release-prep-C08: lint follows successful tests only', () => {
    const result = exerciseHook([ok(), ok(), ok()]);
    expect(result.events).toContain('tests:success');
    expect(result.events).toContain('lint:start');
    expect(result.events.indexOf('tests:success')).toBeLessThan(result.events.indexOf('lint:start'));
    expect(result.events.at(-1)).toBe('complete:success');
  });

  it('blocks when the package manager could not start without printing its error', () => {
    const result = exerciseHook([{ status: null, error: new Error('private command detail') }]);
    expect(result.exits).toEqual([1]);
    expect(result.calls).toHaveLength(2);
    expect(result.messages).toEqual([expect.stringContaining('could not start during build; commit blocked')]);
    expect(result.messages.join(' ')).not.toContain('private command detail');
  });

  it('blocks an absent exit status even when no signal or error is reported', () => {
    const result = exerciseHook([ok(), ok(), { status: null }]);
    expect(result.exits).toEqual([1]);
    expect(result.messages).toEqual([expect.stringContaining('did not report a valid exit status during lint; commit blocked')]);
  });

  it('retains the failing child exit code and skips later checks', () => {
    const result = exerciseHook([ok(), { status: 42 }]);
    expect(result.exits).toEqual([42]);
    expect(result.calls).toHaveLength(3);
    expect(result.messages).toEqual([expect.stringContaining('failed with exit code 42 during tests; commit blocked')]);
  });

  it('blocks before validation if Git cannot enumerate local bindings', () => {
    const result = exerciseHook([], { status: 1, stdout: '' });
    expect(result.exits).toEqual([1]);
    expect(result.calls).toHaveLength(1);
    expect(result.messages).toEqual([expect.stringContaining('commit verification was not started')]);
  });
});
