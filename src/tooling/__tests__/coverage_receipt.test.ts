import { EventEmitter } from 'node:events';
import { constants } from 'node:os';
import { join } from 'node:path';

const policy = require('../../../scripts/lib/coverage-receipt-policy.cjs');
const runner = require('../../../scripts/run-coverage-with-receipt.cjs');

const HEAD = 'a'.repeat(40);
const identity = { serverUrl: 'https://github.com', repository: 'vypdev/copilot',
  runId: '12345', attempt: '2', headSha: HEAD };
const env = { GITHUB_STEP_SUMMARY: '/tmp/summary', GITHUB_REPOSITORY: identity.repository,
  GITHUB_SERVER_URL: identity.serverUrl, GITHUB_RUN_ID: identity.runId, GITHUB_RUN_ATTEMPT: identity.attempt,
  COPILOT_CI_SOURCE_HEAD: HEAD };
const phases = ['jest-coverage', 'coverage-budgets', 'setup-acceptance',
  'publisher-acceptance', 'extension-tests'].map(id => ({ id, command: id, args: [] }));

function child(code: number | null, signal: string | null = null) {
  const process = new EventEmitter() as EventEmitter & { pid: number; kill: jest.Mock };
  process.pid = 321;
  process.kill = jest.fn();
  queueMicrotask(() => process.emit('close', code, signal));
  return process;
}

function fakeDependencies(codes: readonly (number | null)[]) {
  const appendSummary = jest.fn(async (_path: string, _receipt: string, _encoding: string) => undefined);
  const stderr = { write: jest.fn((_message: string) => true) };
  let next = 0;
  const spawnChild = jest.fn((_command: string, _args: readonly string[], _options: unknown) => child(codes[next++] ?? null));
  return { appendSummary, stderr, spawnChild, phases, env, clock: () => 42000 };
}

function knownHostSignal(): readonly [string, number] {
  const signal = Object.entries(constants.signals).find(([name, number]) =>
    /^SIG[A-Z0-9]+$/.test(name) && Number.isInteger(number));
  if (!signal) throw new Error('The host exposes no numeric signal for the coverage receipt test.');
  return signal;
}

describe('same-job coverage receipt policy', () => {
  it('records only a directly observed exit, a known signal, or unknown evidence', () => {
    const [knownSignal] = knownHostSignal();
    expect(policy.observedChildResult(0, null)).toEqual({ kind: 'exit', code: 0 });
    expect(policy.observedChildResult(23, null)).toEqual({ kind: 'exit', code: 23 });
    expect(policy.observedChildResult(256, null)).toEqual({ kind: 'exit', code: 256 });
    expect(policy.observedChildResult(Number.MAX_SAFE_INTEGER + 1, null)).toEqual({ kind: 'unknown' });
    expect(policy.observedChildResult(null, knownSignal)).toEqual({ kind: 'signal', signal: knownSignal });
    expect(policy.observedChildResult(null, null)).toEqual({ kind: 'unknown' });
    expect(policy.observedChildResult(0, null, true)).toEqual({ kind: 'unknown' });
    expect(policy.observedChildResult(null, 'UNTRUSTED')).toEqual({ kind: 'unknown' });
  });

  it('keeps an absent signal unknown with a limited host signal map', () => {
    try {
      jest.isolateModules(() => {
        jest.doMock('node:os', () => ({ constants: { signals: { SIGINT: 2 } } }));
        const limitedPolicy = require('../../../scripts/lib/coverage-receipt-policy.cjs');
        expect(limitedPolicy.observedChildResult(null, 'SIGINT')).toEqual({ kind: 'signal', signal: 'SIGINT' });
        const unknown = limitedPolicy.observedChildResult(null, 'SIGPIPE');
        expect(unknown).toEqual({ kind: 'unknown' });
        expect(limitedPolicy.renderCoverageReceipt({ phaseId: 'jest-coverage', result: unknown,
          elapsedMs: 0, identity })).toContain('**Observed child result:** Unknown;');
      });
    } finally {
      jest.dontMock('node:os');
    }
  });

  it('renders the exact run, attempt, PR head, safe phase and native log link', () => {
    const receipt = policy.renderCoverageReceipt({ phaseId: 'publisher-acceptance',
      result: { kind: 'exit', code: 1 }, elapsedMs: 42000, identity });
    expect(receipt).toContain('**Status:** Failed');
    expect(receipt).toContain('Publisher acceptance validation');
    expect(receipt).toContain('Exit code 1');
    expect(receipt).toContain('42 s');
    expect(receipt).toContain(`Head \`${HEAD}\``);
    expect(receipt).toContain('https://github.com/vypdev/copilot/actions/runs/12345/attempts/2');
    expect(receipt.length).toBeLessThan(1000);
  });

  it('uses the validated Actions server origin for both links on an enterprise host', () => {
    const receipt = policy.renderCoverageReceipt({ phaseId: 'jest-coverage',
      result: { kind: 'exit', code: 1 }, elapsedMs: 1,
      identity: { ...identity, serverUrl: 'https://github.enterprise.example/' } });
    const enterpriseLink = 'https://github.enterprise.example/vypdev/copilot/actions/runs/12345/attempts/2';
    expect(receipt.split(enterpriseLink)).toHaveLength(3);
    expect(receipt).not.toContain('https://github.com/');
  });

  it.each(['', 'http://github.enterprise.example', 'https://name:secret@github.enterprise.example',
    'https://github.enterprise.example/path', 'https://github.enterprise.example/?token=secret',
    'https://github.enterprise.example/#fragment', 'https://github.enterprise.example\nother.host',
    'javascript:alert(1)'])(
    'omits native links for an unsafe Actions server URL: %s', serverUrl => {
      const receipt = policy.renderCoverageReceipt({ phaseId: 'jest-coverage',
        result: { kind: 'unknown' }, elapsedMs: 1, identity: { ...identity, serverUrl } });
      expect(policy.safeRunIdentity({ ...identity, serverUrl })).toBeUndefined();
      expect(receipt).toContain('Run identity unavailable');
      if (serverUrl) expect(receipt).not.toContain(serverUrl);
      expect(receipt).not.toContain('](https://');
    },
  );

  it('keeps unobserved evidence and cancellation distinct from success and failure', () => {
    const unknown = policy.renderCoverageReceipt({ phaseId: 'jest-coverage',
      result: { kind: 'unknown' }, elapsedMs: 1, identity });
    expect(unknown).toContain('**Status:** Incomplete');
    expect(unknown).toContain('child result was not observed');
    const canceled = policy.renderCoverageReceipt({ phaseId: 'jest-coverage',
      result: { kind: 'signal', signal: 'SIGTERM' }, elapsedMs: 1, identity,
      cancellationRequested: true });
    expect(canceled).toContain('**Status:** Canceled');
    expect(canceled).toContain('Signal SIGTERM');
    const success = policy.renderCoverageReceipt({ phaseId: 'extension-tests',
      result: { kind: 'exit', code: 0 }, elapsedMs: 1, identity });
    expect(success).toContain('**Status:** Passed');
  });

  it('rejects hostile identity and never echoes additional diagnostic data', () => {
    const untrustedDetail = 'untrusted input marker';
    const receipt = policy.renderCoverageReceipt({ phaseId: untrustedDetail,
      result: { kind: 'unknown', rawOutput: untrustedDetail }, elapsedMs: Number.NaN,
      identity: { ...identity, repository: `vypdev/copilot\n${untrustedDetail}` }, untrustedDetail });
    expect(receipt).toContain('Run identity unavailable');
    expect(receipt).toContain('Unknown coverage phase');
    expect(receipt).not.toContain(untrustedDetail);
    expect(receipt).not.toContain('https://github.com/');
    expect(policy.safeRunIdentity({ ...identity, headSha: 'not-a-head' })).toBeUndefined();
    expect(policy.safeRunIdentity()).toBeUndefined();
    expect(policy.safeRunIdentity({ ...identity, runId: '0' })).toBeUndefined();
    expect(policy.safeRunIdentity({ ...identity, attempt: '0' })).toBeUndefined();
    expect(policy.safeRunIdentity({ ...identity, serverUrl: undefined })).toBeUndefined();
  });

  it('keeps the existing five coverage commands and their order', () => {
    const plan = runner.coveragePhases({ root: '/repo', nodePath: '/usr/bin/node',
      platform: 'linux', packageManagerPath: undefined });
    expect(plan.map((phase: { id: string }) => phase.id)).toEqual(phases.map(phase => phase.id));
    expect(plan[0].args).toEqual([join('/repo', 'scripts/run-jest.cjs'), '--coverage', '--json',
      '--outputFile=coverage/setup-acceptance-jest.json']);
    expect(plan[1].args).toEqual([join('/repo', 'scripts/validate-coverage-budgets.cjs')]);
    expect(plan[2].args).toEqual([join('/repo', 'scripts/validate-setup-assistant-acceptance.cjs'),
      'coverage/setup-acceptance-jest.json']);
    expect(plan[3].args).toEqual([join('/repo', 'scripts/validate-setup-publisher-acceptance.cjs'),
      'coverage/setup-acceptance-jest.json']);
    expect(plan[4].command).toBe('pnpm');
    expect(plan[4].args).toEqual(['run', 'test:extension']);
  });

  it('launches the package-manager JavaScript CLI through Node on Windows', () => {
    const plan = runner.coveragePhases({ root: 'C:\\repo', nodePath: 'C:\\node\\node.exe',
      platform: 'win32', packageManagerPath: 'C:\\pnpm\\pnpm.cjs' });
    expect(plan[4]).toEqual({ id: 'extension-tests', command: 'C:\\node\\node.exe',
      args: ['C:\\pnpm\\pnpm.cjs', 'run', 'test:extension'] });
  });

  it('uses the package CLI solely to start the tested runner', () => {
    const main = jest.fn();
    jest.isolateModules(() => {
      jest.doMock('../../../scripts/run-coverage-with-receipt.cjs', () => ({ main }));
      require('../../../scripts/coverage-receipt-cli.cjs');
    });
    jest.dontMock('../../../scripts/run-coverage-with-receipt.cjs');
    expect(main).toHaveBeenCalledTimes(1);
  });
});

describe('coverage command adapter', () => {
  it('observes a real direct child without a GitHub summary', async () => {
    const result = await runner.runCoverageChain({
      phases: [{ id: 'jest-coverage', command: process.execPath, args: ['-e', 'process.exit(0)'] }],
      signals: new EventEmitter(), env: {},
    });
    expect(result).toMatchObject({ exitCode: 0, receiptWritten: false });
  });

  it('runs every phase once and preserves success', async () => {
    const f = fakeDependencies([0, 0, 0, 0, 0]);
    const result = await runner.runCoverageChain(f);
    expect(result).toMatchObject({ exitCode: 0, receiptWritten: true });
    expect(f.spawnChild).toHaveBeenCalledTimes(5);
    expect(f.spawnChild).toHaveBeenCalledWith('jest-coverage', [],
      { stdio: 'inherit', detached: process.platform !== 'win32' });
    expect(f.appendSummary).toHaveBeenCalledTimes(1);
    expect(f.appendSummary.mock.calls[0][1]).toContain('**Status:** Passed');
  });

  it('passes the workflow server origin to the bounded receipt policy', async () => {
    const f = fakeDependencies([17]);
    f.phases = [phases[0]];
    const result = await runner.runCoverageChain({ ...f,
      env: { ...f.env, GITHUB_SERVER_URL: 'https://github.enterprise.example' } });
    expect(result).toMatchObject({ exitCode: 17, receiptWritten: true });
    expect(f.appendSummary.mock.calls[0][1]).toContain(
      'https://github.enterprise.example/vypdev/copilot/actions/runs/12345/attempts/2');
    expect(f.appendSummary.mock.calls[0][1]).not.toContain('https://github.com/');
  });

  it('preserves a nonzero exit and stops before later phases', async () => {
    const f = fakeDependencies([0, 17]);
    const result = await runner.runCoverageChain(f);
    expect(result.exitCode).toBe(17);
    expect(f.spawnChild).toHaveBeenCalledTimes(2);
    expect(f.appendSummary.mock.calls[0][1]).toContain('Coverage budget validation');
    expect(f.appendSummary.mock.calls[0][1]).toContain('Exit code 17');
  });

  it('shows an observed wide exit without letting POSIX wrap a failure to success', async () => {
    const f = fakeDependencies([256]);
    const result = await runner.runCoverageChain({ ...f, platform: 'linux',
      signals: new EventEmitter() });
    expect(result.exitCode).toBe(1);
    expect(f.spawnChild).toHaveBeenCalledTimes(1);
    expect(f.appendSummary.mock.calls[0][1]).toContain('**Status:** Failed');
    expect(f.appendSummary.mock.calls[0][1]).toContain('Exit code 256');
    expect(runner.commandExitCode({ kind: 'exit', code: 256 }, 'win32')).toBe(256);
    expect(runner.commandExitCode({ kind: 'exit', code: 0x1_0000_0000 }, 'win32')).toBe(1);
  });

  it('records a directly observed signal and retains a failed result', async () => {
    const [signal, number] = knownHostSignal();
    const f = fakeDependencies([null]);
    f.spawnChild.mockImplementationOnce(() => child(null, signal));
    const result = await runner.runCoverageChain(f);
    expect(result.exitCode).toBe(128 + number);
    expect(f.appendSummary.mock.calls[0][1]).toContain(`Signal ${signal}`);
    expect(f.spawnChild).toHaveBeenCalledTimes(1);
  });

  it('forwards cancellation without starting the next phase', async () => {
    const f = fakeDependencies([]);
    const signals = new EventEmitter();
    const process = new EventEmitter() as EventEmitter & { pid: number; kill: jest.Mock };
    process.pid = 321;
    process.kill = jest.fn();
    const kill = jest.fn((_pid: number, signal: string) => queueMicrotask(() => process.emit('close', null, signal)));
    f.spawnChild.mockImplementationOnce(() => {
      queueMicrotask(() => signals.emit('SIGTERM'));
      return process;
    });
    const result = await runner.runCoverageChain({ ...f, signals, kill, platform: 'linux' });
    expect(result).toMatchObject({ cancellationSignal: 'SIGTERM', exitCode: 143 });
    expect(kill).toHaveBeenCalledWith(-321, 'SIGTERM');
    expect(f.spawnChild).toHaveBeenCalledTimes(1);
    expect(f.appendSummary.mock.calls[0][1]).toContain('**Status:** Canceled');
    expect(signals.listenerCount('SIGTERM')).toBe(0);
  });

  it('reports an unknown child result after a spawn failure', async () => {
    const f = fakeDependencies([]);
    f.spawnChild.mockImplementationOnce(() => { throw new Error('private spawn detail'); });
    const result = await runner.runCoverageChain(f);
    expect(result.exitCode).toBe(1);
    expect(f.spawnChild).toHaveBeenCalledTimes(1);
    expect(f.appendSummary.mock.calls[0][1]).toContain('child result was not observed');
    expect(f.appendSummary.mock.calls[0][1]).not.toContain('private spawn detail');
  });

  it('does not replace the original command failure when the summary cannot be written', async () => {
    const f = fakeDependencies([12]);
    f.appendSummary.mockRejectedValueOnce(new Error('private file detail'));
    const result = await runner.runCoverageChain(f);
    expect(result).toMatchObject({ exitCode: 12, receiptWritten: false });
    expect(f.stderr.write).toHaveBeenCalledWith('Coverage receipt unavailable (summary-write-failed).\n');
    expect(f.stderr.write.mock.calls[0][0]).not.toContain('private file detail');
  });

  it('retains a cancellation received while publishing an already observed result', async () => {
    const f = fakeDependencies([0]);
    f.phases = [phases[0]];
    const signals = new EventEmitter();
    f.appendSummary.mockImplementationOnce(async () => { signals.emit('SIGTERM'); });
    const result = await runner.runCoverageChain({ ...f, signals });
    expect(result).toMatchObject({ exitCode: 143, cancellationSignal: 'SIGTERM', receiptWritten: true });
    expect(f.appendSummary).toHaveBeenCalledTimes(2);
    expect(f.appendSummary.mock.calls[0][1]).toContain('**Status:** Passed');
    expect(f.appendSummary.mock.calls[1][1]).toContain('the job remains canceled');
    expect(signals.listenerCount('SIGTERM')).toBe(0);
  });

  it('keeps cancellation when its summary correction cannot be appended', async () => {
    const f = fakeDependencies([0]);
    f.phases = [phases[0]];
    const signals = new EventEmitter();
    f.appendSummary.mockImplementationOnce(async () => { signals.emit('SIGINT'); });
    f.appendSummary.mockRejectedValueOnce(new Error('private file detail'));
    const result = await runner.runCoverageChain({ ...f, signals });
    expect(result).toMatchObject({ exitCode: 130, cancellationSignal: 'SIGINT', receiptWritten: true });
    expect(f.stderr.write).toHaveBeenCalledWith(
      'Coverage receipt cancellation update unavailable (summary-write-failed).\n');
    expect(f.stderr.write.mock.calls[0][0]).not.toContain('private file detail');
  });

  it('keeps local execution successful without a GitHub summary file', async () => {
    const f = fakeDependencies([0, 0, 0, 0, 0]);
    const result = await runner.runCoverageChain({ ...f, env: {} });
    expect(result).toMatchObject({ exitCode: 0, receiptWritten: false });
    expect(f.appendSummary).not.toHaveBeenCalled();
  });

  it('reports a missing GitHub summary path without changing the command result', async () => {
    const f = fakeDependencies([9]);
    const result = await runner.runCoverageChain({ ...f, env: { GITHUB_ACTIONS: 'true' } });
    expect(result).toMatchObject({ exitCode: 9, receiptWritten: false });
    expect(f.stderr.write).toHaveBeenCalledWith('Coverage receipt unavailable (summary-path-missing).\n');
  });

  it('does not infer an exit after a child error event', async () => {
    const f = fakeDependencies([]);
    f.spawnChild.mockImplementationOnce(() => {
      const process = new EventEmitter() as EventEmitter & { pid: number; kill: jest.Mock };
      process.pid = 321;
      process.kill = jest.fn();
      queueMicrotask(() => {
        process.emit('error', new Error('private child detail'));
        process.emit('close', 0, null);
      });
      return process;
    });
    const result = await runner.runCoverageChain(f);
    expect(result.exitCode).toBe(1);
    expect(f.appendSummary.mock.calls[0][1]).toContain('child result was not observed');
    expect(f.appendSummary.mock.calls[0][1]).not.toContain('private child detail');
  });

  it('retains cancellation when process-group signaling fails', async () => {
    const f = fakeDependencies([]);
    const signals = new EventEmitter();
    f.spawnChild.mockImplementationOnce(() => {
      queueMicrotask(() => signals.emit('SIGTERM'));
      return child(143);
    });
    const kill = jest.fn(() => { throw new Error('unavailable group'); });
    const result = await runner.runCoverageChain({ ...f, signals, kill, platform: 'linux' });
    expect(result).toMatchObject({ cancellationSignal: 'SIGTERM', exitCode: 143 });
    expect(f.appendSummary.mock.calls[0][1]).toContain('**Status:** Canceled');
    expect(f.appendSummary.mock.calls[0][1]).not.toContain('unavailable group');
  });

  it('forwards a Windows cancellation to the directly observed child', async () => {
    const f = fakeDependencies([]);
    const signals = new EventEmitter();
    const process = new EventEmitter() as EventEmitter & { pid: number; kill: jest.Mock };
    process.pid = 321;
    process.kill = jest.fn((_signal: string) => queueMicrotask(() => process.emit('close', null, 'SIGINT')));
    f.spawnChild.mockImplementationOnce(() => {
      queueMicrotask(() => signals.emit('SIGINT'));
      return process;
    });
    const result = await runner.runCoverageChain({ ...f, signals, platform: 'win32' });
    expect(result.cancellationSignal).toBe('SIGINT');
    expect(process.kill).toHaveBeenCalledWith('SIGINT');
    expect(f.appendSummary.mock.calls[0][1]).toContain('Signal SIGINT');
  });

  it('sets the process result without replacing failure or cancellation', async () => {
    const self = { pid: 7, exitCode: 0, kill: jest.fn() };
    const report = jest.fn();
    await runner.main({ run: async () => ({ exitCode: 19 }), self, report });
    expect(self.exitCode).toBe(19);
    expect(self.kill).not.toHaveBeenCalled();
    await runner.main({ run: async () => ({ exitCode: 143, cancellationSignal: 'SIGTERM' }), self, report });
    expect(self.kill).toHaveBeenCalledWith(7, 'SIGTERM');
    expect(report).not.toHaveBeenCalled();
  });

  it('reports an unexpected runner error without exposing its details', async () => {
    const self = { pid: 7, exitCode: 0, kill: jest.fn() };
    const report = jest.fn();
    await runner.main({ run: async () => { throw new Error('private runner detail'); }, self, report });
    expect(self.exitCode).toBe(1);
    expect(report).toHaveBeenCalledWith('Coverage command unavailable (runner-error).');
    expect(report.mock.calls[0][0]).not.toContain('private runner detail');
  });
});
