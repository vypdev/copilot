#!/usr/bin/env node
/** Bounded Git/process adapter for the repository's release and hotfix preparation jobs. */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { classifyProcessResult, earlyFailure, normalizeBranch, parseRemoteRef, renderSummary, safeReceipt } = require('./policy.cjs');

const SHA = /^[a-f0-9]{40}$/u;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const MODE = new Set(['version', 'compiled']);
const KIND = new Set(['release', 'hotfix']);

function artifactPaths(env) {
  if (!path.isAbsolute(env.RUNNER_TEMP ?? '') || !/^\d+$/u.test(env.GITHUB_RUN_ID ?? '')
    || !/^\d+$/u.test(env.GITHUB_RUN_ATTEMPT ?? '') || !/^[a-z0-9-]+$/u.test(env.GITHUB_JOB ?? '')) {
    throw new Error('Invalid runner identity');
  }
  const stem = `copilot-preparation-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-${env.GITHUB_JOB}`;
  return { receipt: path.join(env.RUNNER_TEMP, `${stem}.json`), hook: path.join(env.RUNNER_TEMP, `${stem}-hook.json`) };
}

function observed(result) {
  const safe = classifyProcessResult(result);
  return safe.kind === 'success' ? { status: 0 }
    : safe.kind === 'exit' ? { status: safe.code }
      : safe.kind === 'signal' ? { signal: safe.signal } : {};
}

function runGit(args, options = {}) {
  return spawnSync('git', args, {
    cwd: process.cwd(), encoding: 'utf8', maxBuffer: 65536,
    stdio: options.inherit ? 'inherit' : 'pipe',
    env: options.env ?? process.env,
  });
}

function output(result) {
  return typeof result.stdout === 'string' ? result.stdout.trim() : '';
}

function readHook(paths) {
  try {
    const data = JSON.parse(fs.readFileSync(paths.hook, 'utf8'));
    if (!['build', 'tests', 'lint', 'complete'].includes(data.stage)) return undefined;
    return { stage: data.stage, result: { status: data.status, signal: data.signal } };
  } catch { return undefined; }
}

function writeReceipt(paths, state) {
  const safe = safeReceipt(state);
  fs.writeFileSync(paths.receipt, `${JSON.stringify(safe)}\n`, { mode: 0o600 });
}

function appendOutput(sha) {
  const file = process.env.GITHUB_OUTPUT;
  if (!path.isAbsolute(file ?? '') || !SHA.test(sha)) throw new Error('Invalid output boundary');
  fs.appendFileSync(file, `candidate-sha=${sha}\n`);
}

function fail(paths, stage, result = {}, candidate = 'none', localSha, reason = 'unknown') {
  writeReceipt(paths, { stage, result, candidate, localSha, reason });
  process.exitCode = 1;
}

function runCommit(mode) {
  let paths;
  let stage = 'source';
  let localSha;
  try {
    paths = artifactPaths(process.env);
    fs.rmSync(paths.receipt, { force: true });
    fs.rmSync(paths.hook, { force: true });
    const kind = process.env.PREPARE_KIND;
    const version = process.env.PREPARE_VERSION;
    const branch = normalizeBranch(process.env.SOURCE_BRANCH);
    const expected = process.env.EXPECTED_SOURCE_SHA;
    if (!MODE.has(mode) || !KIND.has(kind) || !VERSION.test(version ?? '')
      || !branch?.startsWith(`${kind}/`) || !SHA.test(expected ?? '')) {
      fail(paths, stage, {}, 'none', undefined, 'invalid-input');
      return;
    }
    writeReceipt(paths, { stage, candidate: 'none' });
    const head = runGit(['rev-parse', 'HEAD']);
    const sourceSha = output(head);
    if (classifyProcessResult(head).kind !== 'success' || sourceSha !== expected) {
      fail(paths, stage, observed(head), 'none', undefined, 'source-moved');
      return;
    }
    const remoteBefore = runGit(['ls-remote', '--heads', 'origin', branch]);
    if (classifyProcessResult(remoteBefore).kind !== 'success'
      || parseRemoteRef(output(remoteBefore), branch) !== sourceSha) {
      fail(paths, stage, observed(remoteBefore), 'none', undefined, 'source-moved');
      return;
    }
    stage = 'stage';
    writeReceipt(paths, { stage, candidate: 'none' });
    const target = mode === 'version' ? 'package.json' : 'build/';
    const stagedBefore = runGit(['diff', '--cached', '--name-only']);
    const priorPaths = output(stagedBefore).split('\n').filter(Boolean);
    if (classifyProcessResult(stagedBefore).kind !== 'success'
      || priorPaths.some(name => mode === 'version' ? name !== 'package.json' : !name.startsWith('build/'))) {
      fail(paths, stage, observed(stagedBefore), 'none', undefined, 'staged-changes');
      return;
    }
    const add = runGit(['add', '-A', '--', target]);
    if (classifyProcessResult(add).kind !== 'success') {
      fail(paths, stage, observed(add));
      return;
    }
    const staged = runGit(['diff', '--cached', '--name-only']);
    const pathsStaged = output(staged).split('\n').filter(Boolean);
    if (classifyProcessResult(staged).kind !== 'success'
      || pathsStaged.some(name => mode === 'version' ? name !== 'package.json' : !name.startsWith('build/'))) {
      fail(paths, stage, observed(staged), 'none', undefined, 'scope');
      return;
    }
    stage = 'commit';
    writeReceipt(paths, { stage, candidate: 'none' });
    // An empty compiled diff is valid, but the commit hook must still run before candidate proof.
    const commit = runGit(['-c', 'user.name=GitHub Actions', '-c', 'user.email=actions@github.com',
      'commit', ...(pathsStaged.length ? [] : ['--allow-empty']),
      '-m', `gh-action: ${mode === 'version' ? 'prepare' : 'compile'} ${kind} ${version}`], {
      inherit: true, env: { ...process.env, COPILOT_RELEASE_HOOK_STAGE_PATH: paths.hook },
    });
    if (classifyProcessResult(commit).kind !== 'success') {
      const hook = readHook(paths);
      fail(paths, hook?.stage ?? stage, hook?.result && classifyProcessResult(hook.result).kind !== 'success'
        ? hook.result : observed(commit), 'none', undefined, 'commit-failed');
      return;
    }
    const after = runGit(['rev-parse', 'HEAD']);
    localSha = output(after);
    if (classifyProcessResult(after).kind !== 'success' || !SHA.test(localSha) || localSha === sourceSha) {
      fail(paths, 'commit', observed(after), 'none', undefined, 'commit-failed');
      return;
    }
    const completedHook = readHook(paths);
    if (completedHook?.stage !== 'complete' || classifyProcessResult(completedHook.result).kind !== 'success') {
      fail(paths, 'commit', {}, 'partial', localSha, 'hook-unproved');
      return;
    }
    if (mode === 'compiled') {
      const dirty = runGit(['status', '--porcelain', '--untracked-files=no']);
      if (classifyProcessResult(dirty).kind !== 'success' || output(dirty)) {
        fail(paths, 'commit', observed(dirty), 'partial', localSha, 'dirty');
        return;
      }
    }
    stage = 'push';
    writeReceipt(paths, { stage, candidate: 'partial', localSha });
    const remoteAgain = runGit(['ls-remote', '--heads', 'origin', branch]);
    if (classifyProcessResult(remoteAgain).kind !== 'success'
      || parseRemoteRef(output(remoteAgain), branch) !== sourceSha) {
      fail(paths, stage, observed(remoteAgain), 'partial', localSha, 'source-moved');
      return;
    }
    if (localSha !== sourceSha) {
      const push = runGit(['push', 'origin', `HEAD:refs/heads/${branch}`]);
      if (classifyProcessResult(push).kind !== 'success') {
        fail(paths, stage, observed(push), 'partial', localSha, 'push-failed');
        return;
      }
    }
    stage = 'readback';
    writeReceipt(paths, { stage, candidate: 'partial', localSha });
    const remoteAfter = runGit(['ls-remote', '--heads', 'origin', branch]);
    if (classifyProcessResult(remoteAfter).kind !== 'success'
      || parseRemoteRef(output(remoteAfter), branch) !== localSha) {
      fail(paths, stage, observed(remoteAfter), 'partial', localSha, 'remote-unproved');
      return;
    }
    appendOutput(localSha);
    writeReceipt(paths, { stage: 'ready', result: { status: 0 }, candidate: 'ready', localSha, reason: 'ready' });
  } catch {
    if (paths) fail(paths, stage, {}, localSha ? 'partial' : 'none', localSha);
    else {
      console.error('Release preparation could not establish its bounded receipt. No candidate is confirmed.');
      process.exitCode = 1;
    }
  }
}

function writeSummary() {
  let receipt = earlyFailure(process.env) ?? { stage: 'source', candidate: 'none' };
  try {
    const paths = artifactPaths(process.env);
    receipt = JSON.parse(fs.readFileSync(paths.receipt, 'utf8'));
    if (receipt.stage === 'commit') {
      const hook = readHook(paths);
      if (hook) receipt = { ...receipt, ...hook };
    }
  } catch { /* Missing receipt is an unknown failure, never success. */ }
  const language = /^es(?:-|$)/iu.test(process.env.REPOSITORY_LOCALE ?? '') ? 'es' : 'en';
  let summary = renderSummary(receipt, language);
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const runId = process.env.GITHUB_RUN_ID ?? '';
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository) && /^\d+$/u.test(runId)) {
    const label = language === 'es' ? 'Abrir run' : 'Open run';
    summary += `\n[${label}](https://github.com/${repository}/actions/runs/${runId})\n`;
  }
  try {
    if (!path.isAbsolute(process.env.GITHUB_STEP_SUMMARY ?? '')) throw new Error('Invalid summary boundary');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  } catch {
    console.error('Release preparation summary could not be written. The candidate state remains unconfirmed.');
    process.exitCode = 1;
  }
}

if (require.main === module) {
  if (process.argv[2] === 'commit') runCommit(process.argv[3]);
  else if (process.argv[2] === 'summary') writeSummary();
  else {
    console.error('Unknown release preparation command.');
    process.exitCode = 1;
  }
}

module.exports = { runCommit, writeSummary };
