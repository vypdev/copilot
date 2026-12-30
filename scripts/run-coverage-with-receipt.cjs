#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');
const { appendFile } = require('node:fs/promises');
const { constants } = require('node:os');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { observedChildResult, renderCoverageReceipt } = require('./lib/coverage-receipt-policy.cjs');
const { signalPosixProcessGroup } = require('./process-group-signal.cjs');

function coveragePhases({ root = process.cwd(), nodePath = process.execPath,
  platform = process.platform, packageManagerPath = process.env.npm_execpath } = {}) {
  // Windows cannot spawn a package-manager .cmd shim without a shell. pnpm run
  // exposes its JavaScript CLI path, which Node can launch directly.
  const extensionCommand = platform === 'win32' &&
    typeof packageManagerPath === 'string' && /\.(?:c|m)?js$/i.test(packageManagerPath)
    ? { command: nodePath, args: [packageManagerPath, 'run', 'test:extension'] }
    : { command: 'pnpm', args: ['run', 'test:extension'] };
  return [
    { id: 'jest-coverage', command: nodePath,
      args: [join(root, 'scripts/run-jest.cjs'),
        '--coverage', '--json', '--outputFile=coverage/setup-acceptance-jest.json'] },
    { id: 'coverage-budgets', command: nodePath,
      args: [join(root, 'scripts/validate-coverage-budgets.cjs')] },
    { id: 'setup-acceptance', command: nodePath,
      args: [join(root, 'scripts/validate-setup-assistant-acceptance.cjs'),
        'coverage/setup-acceptance-jest.json'] },
    { id: 'publisher-acceptance', command: nodePath,
      args: [join(root, 'scripts/validate-setup-publisher-acceptance.cjs'),
        'coverage/setup-acceptance-jest.json'] },
    { id: 'extension-tests', ...extensionCommand },
  ];
}

function signalExitCode(signal) {
  const number = constants.signals[signal];
  return Number.isInteger(number) ? 128 + number : 1;
}

function commandExitCode(result, platform = process.platform) {
  if (result.kind === 'exit') {
    if (!Number.isSafeInteger(result.code) || result.code < 0) return 1;
    // Both OSes can wrap an oversized parent status back to success.
    const maxExitCode = platform === 'win32' ? 0xffff_ffff : 255;
    return result.code <= maxExitCode ? result.code : 1;
  }
  if (result.kind === 'signal') return signalExitCode(result.signal);
  return 1;
}

async function runCoverageChain({ phases = coveragePhases(), spawnChild = spawn,
  appendSummary = appendFile, signals = process, clock = () => performance.now(),
  env = process.env, stderr = process.stderr, platform = process.platform,
  kill = process.kill } = {}) {
  const started = clock();
  let activeChild;
  let cancellationSignal;
  const forward = signal => {
    if (!cancellationSignal) cancellationSignal = signal;
    if (!activeChild) return;
    try {
      if (platform === 'win32' || !activeChild.pid) activeChild.kill(signal);
      else signalPosixProcessGroup(kill, activeChild.pid, signal);
    } catch {
      // GitHub may have already terminated the process group. The result remains
      // unknown until the direct child's close event is actually observed.
    }
  };
  const onInterrupt = () => forward('SIGINT');
  const onTerminate = () => forward('SIGTERM');
  signals.on('SIGINT', onInterrupt);
  signals.on('SIGTERM', onTerminate);

  let terminal = { phaseId: phases[0]?.id, result: observedChildResult(null, null) };
  let receiptWritten = false;
  try {
    for (const phase of phases) {
      if (cancellationSignal) break;
      terminal = { phaseId: phase.id, result: observedChildResult(null, null) };
      const result = await new Promise(resolve => {
        let child;
        try {
          child = spawnChild(phase.command, phase.args, {
            stdio: 'inherit', detached: platform !== 'win32',
          });
        } catch {
          resolve(observedChildResult(null, null, true));
          return;
        }
        activeChild = child;
        let spawnFailed = false;
        child.once('error', () => { spawnFailed = true; });
        child.once('close', (code, signal) => {
          activeChild = undefined;
          resolve(observedChildResult(code, signal, spawnFailed));
        });
      });
      terminal = { phaseId: phase.id, result };
      if (cancellationSignal || result.kind !== 'exit' || result.code !== 0) break;
    }
    const elapsedMs = Math.max(0, Math.floor(clock() - started));
    if (env.GITHUB_STEP_SUMMARY) {
      const cancellationBeforeWrite = Boolean(cancellationSignal);
      const receipt = renderCoverageReceipt({ ...terminal, elapsedMs,
        cancellationRequested: cancellationBeforeWrite,
        identity: { serverUrl: env.GITHUB_SERVER_URL,
          repository: env.GITHUB_REPOSITORY, runId: env.GITHUB_RUN_ID,
          attempt: env.GITHUB_RUN_ATTEMPT, headSha: env.COPILOT_CI_SOURCE_HEAD } });
      try {
        await appendSummary(env.GITHUB_STEP_SUMMARY, receipt, 'utf8');
        receiptWritten = true;
        if (!cancellationBeforeWrite && cancellationSignal) {
          await appendSummary(env.GITHUB_STEP_SUMMARY,
            `\n**Later event:** ${cancellationSignal} was requested during receipt publication. The observed command result above preceded cancellation; the job remains canceled.\n`, 'utf8');
        }
      } catch {
        stderr.write(receiptWritten
          ? 'Coverage receipt cancellation update unavailable (summary-write-failed).\n'
          : 'Coverage receipt unavailable (summary-write-failed).\n');
      }
    } else if (env.GITHUB_ACTIONS === 'true') {
      stderr.write('Coverage receipt unavailable (summary-path-missing).\n');
    }
    return { exitCode: cancellationSignal ? signalExitCode(cancellationSignal)
      : commandExitCode(terminal.result, platform), cancellationSignal, receiptWritten };
  } finally {
    signals.removeListener('SIGINT', onInterrupt);
    signals.removeListener('SIGTERM', onTerminate);
  }
}

async function main({ run = runCoverageChain, self = process, report = console.error } = {}) {
  try {
    const { exitCode, cancellationSignal } = await run();
    if (cancellationSignal) self.kill(self.pid, cancellationSignal);
    else self.exitCode = exitCode;
  } catch {
    report('Coverage command unavailable (runner-error).');
    self.exitCode = 1;
  }
}

module.exports = { coveragePhases, commandExitCode, runCoverageChain, main };
