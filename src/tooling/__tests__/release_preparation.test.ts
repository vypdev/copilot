import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const policy = require('../../../scripts/release-preparation/policy.cjs');
const { recordReleaseStage } = require('../../../scripts/git-hooks/release-stage-receipt.cjs');
const adapter = path.resolve('scripts/release-preparation/prepare.cjs');
const preparation = require('../../../scripts/release-preparation/prepare.cjs');
const roots: string[] = [];
const branch = 'release/test-preparation';
const version = '1.0.1';
const receiptName = 'copilot-preparation-1201-1-prepare-version-files.json';
const sha = 'a'.repeat(40);

function git(cwd: string, ...args: string[]): string {
  const root = roots.find(item => cwd.startsWith(item));
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...(root ? { GIT_CONFIG_GLOBAL: path.join(root, 'global.gitconfig') } : {}) } }).trim();
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'copilot-release-preparation-'));
  roots.push(root);
  const remote = path.join(root, 'remote.git');
  const checkout = path.join(root, 'checkout');
  const runner = path.join(root, 'runner');
  mkdirSync(runner);
  writeFileSync(path.join(root, 'global.gitconfig'), '');
  git(root, 'init', '--bare', '-q', remote);
  git(root, 'clone', '-q', remote, checkout);
  git(checkout, 'checkout', '-q', '-b', branch);
  writeFileSync(path.join(checkout, 'package.json'), '{"version":"1.0.0"}\n');
  mkdirSync(path.join(checkout, 'build'));
  writeFileSync(path.join(checkout, 'build', 'index.js'), 'module.exports = 1;\n');
  git(checkout, 'add', '-A');
  git(checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture source');
  git(checkout, 'push', '-q', '-u', 'origin', branch);
  const source = git(checkout, 'rev-parse', 'HEAD');
  writeFileSync(path.join(checkout, 'package.json'), `{"version":"${version}"}\n`);
  const result = { root, remote, checkout, runner, source, output: path.join(runner, 'output'), summary: path.join(runner, 'summary') };
  installSuccessfulCommitHook(result);
  return result;
}

type Fixture = ReturnType<typeof fixture>;

function run(f: Fixture, overrides: Record<string, string> = {}, mode: 'version' | 'compiled' = 'version') {
  const settings = {
    GIT_CONFIG_GLOBAL: path.join(f.root, 'global.gitconfig'), RUNNER_TEMP: f.runner,
    GITHUB_RUN_ID: '1201', GITHUB_RUN_ATTEMPT: '1', GITHUB_JOB: 'prepare-version-files',
    GITHUB_OUTPUT: f.output, GITHUB_STEP_SUMMARY: f.summary, GITHUB_REPOSITORY: 'vypdev/copilot',
    PREPARE_KIND: 'release', PREPARE_VERSION: version, SOURCE_BRANCH: branch,
    EXPECTED_SOURCE_SHA: f.source, ...overrides,
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const cwd = process.cwd(); const exitCode = process.exitCode;
  try {
    Object.assign(process.env, settings);
    process.chdir(f.checkout);
    process.exitCode = 0;
    preparation.runCommit(mode);
    return { status: process.exitCode ?? 0 };
  } finally {
    process.chdir(cwd);
    process.exitCode = exitCode;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

function receipt(f: Fixture) {
  return JSON.parse(readFileSync(path.join(f.runner, receiptName), 'utf8'));
}

function summaryInProcess(f: Fixture, overrides: Record<string, string> = {}) {
  const settings = { RUNNER_TEMP: f.runner, GITHUB_RUN_ID: '1201', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_JOB: 'prepare-version-files', GITHUB_STEP_SUMMARY: f.summary,
    GITHUB_REPOSITORY: 'vypdev/copilot', REPOSITORY_LOCALE: 'en-US', ...overrides };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const exitCode = process.exitCode;
  try {
    Object.assign(process.env, settings); process.exitCode = 0;
    preparation.writeSummary();
    return process.exitCode ?? 0;
  } finally {
    process.exitCode = exitCode;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

function remoteHead(f: Fixture) {
  return git(f.root, '--git-dir', f.remote, 'rev-parse', `refs/heads/${branch}`);
}

function hook(f: Fixture, name: string, content: string) {
  const file = path.join(f.remote, 'hooks', name);
  writeFileSync(file, `#!/bin/sh\n${content}\n`);
  chmodSync(file, 0o755);
  return file;
}

function installSuccessfulCommitHook(f: Fixture, before = '') {
  const file = path.join(f.checkout, '.git', 'hooks', 'pre-commit');
  writeFileSync(file, `#!/bin/sh\n${before}printf '%s\\n' '{"stage":"complete","status":0,"signal":null}' > "$COPILOT_RELEASE_HOOK_STAGE_PATH"\n`);
  chmodSync(file, 0o755);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('release preparation result policy', () => {
  it.each([
    ['PREPARE_INSTALL_OUTCOME', 'dependencies'],
    ['PREPARE_VERSION_OUTCOME', 'version'],
    ['PREPARE_BUILD_OUTCOME', 'build-validation'],
    ['PREPARE_VERIFICATION_OUTCOME', 'verification'],
  ])('retains the failed workflow phase from %s without inventing a process result', (key, stage) => {
    expect(policy.earlyFailure({ [key]: 'failure' })).toEqual({ stage, candidate: 'none', result: { kind: 'unknown' }, reason: 'unknown' });
    expect(policy.earlyFailure({ [key]: 'success' })).toBeUndefined();
    expect(policy.earlyFailure({ [key]: 'private token' })).toBeUndefined();
  });
  it('release-prep-C01: a successful child exit is success', () => {
    expect(policy.classifyProcessResult({ status: 0 })).toEqual({ kind: 'success' });
  });
  it('release-prep-C02: a nonzero child exit retains a bounded code', () => {
    expect(policy.classifyProcessResult({ status: 42 })).toEqual({ kind: 'exit', code: 42 });
  });
  it('release-prep-C03: an observed signal is retained', () => {
    expect(policy.classifyProcessResult({ status: null, signal: 'SIGTERM' })).toEqual({ kind: 'signal', signal: 'SIGTERM' });
  });
  it('release-prep-C04: an absent result is unknown', () => {
    expect(policy.classifyProcessResult({ status: null })).toEqual({ kind: 'unknown' });
  });
  it('release-prep-C05: unsupported resource detail cannot prove a candidate', () => {
    const safe = policy.safeReceipt({ stage: 'kernel', result: { status: 0 }, reason: 'oom', candidate: 'ready', localSha: sha });
    expect(safe).toMatchObject({ stage: 'source', reason: 'unknown', candidate: 'none' });
    expect(JSON.stringify(safe)).not.toContain('oom');
  });
});

describe('release preparation hook receipt', () => {
  it('release-prep-C09: abrupt hook termination retains last stage without an invented signal', () => {
    const f = fixture();
    writeFileSync(path.join(f.runner, receiptName), JSON.stringify({ stage: 'commit', candidate: 'none', result: { kind: 'unknown' }, reason: 'unknown' }));
    const hookFile = path.join(f.runner, 'copilot-preparation-1201-1-prepare-version-files-hook.json');
    recordReleaseStage('build', undefined, { RUNNER_TEMP: f.runner, COPILOT_RELEASE_HOOK_STAGE_PATH: hookFile });
    const result = spawnSync(process.execPath, [adapter, 'summary'], { cwd: f.checkout, encoding: 'utf8', env: {
      ...process.env, RUNNER_TEMP: f.runner, GITHUB_RUN_ID: '1201', GITHUB_RUN_ATTEMPT: '1',
      GITHUB_JOB: 'prepare-version-files', GITHUB_STEP_SUMMARY: f.summary,
      GITHUB_REPOSITORY: 'vypdev/copilot', REPOSITORY_LOCALE: 'en-US',
    } });
    expect(result.status).toBe(0);
    const summary = readFileSync(f.summary, 'utf8');
    expect(summary).toContain('Last observed phase: build');
    expect(summary).toContain('Process result: unknown');
    expect(summary).not.toContain('SIGTERM');
  });
  it('a receipt outside runner scratch blocks the hook', () => {
    const f = fixture(); const exit = jest.spyOn(process, 'exit').mockImplementation(() => { throw new Error('blocked'); });
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => recordReleaseStage('build', undefined, { RUNNER_TEMP: f.runner, COPILOT_RELEASE_HOOK_STAGE_PATH: path.join(f.root, 'outside') })).toThrow('blocked');
      expect(exit).toHaveBeenCalledWith(1);
    } finally { exit.mockRestore(); error.mockRestore(); }
  });
  it('release-prep-C10: a child error message never enters the receipt', () => {
    const f = fixture(); const file = path.join(f.runner, 'hook.json');
    recordReleaseStage('build', { status: null, error: new Error('private token') }, { RUNNER_TEMP: f.runner, COPILOT_RELEASE_HOOK_STAGE_PATH: file });
    expect(readFileSync(file, 'utf8')).not.toContain('private token');
  });
  it('writes a localized Job Summary with a safe run link after exact proof', () => {
    const f = fixture();
    writeFileSync(path.join(f.runner, receiptName), JSON.stringify({ stage: 'ready', candidate: 'ready', result: { status: 0 }, reason: 'ready', localSha: sha }));
    expect(summaryInProcess(f, { REPOSITORY_LOCALE: 'es-ES' })).toBe(0);
    const summary = readFileSync(f.summary, 'utf8');
    expect(summary).toContain('Candidato: confirmado');
    expect(summary).toContain('[Abrir run](https://github.com/vypdev/copilot/actions/runs/1201)');
  });
  it('treats a missing process receipt as unknown and does not invent a candidate', () => {
    const f = fixture(); expect(summaryInProcess(f, { GITHUB_REPOSITORY: 'invalid' })).toBe(0);
    const summary = readFileSync(f.summary, 'utf8');
    expect(summary).toContain('Process result: unknown');
    expect(summary).toContain('Candidate: none');
    expect(summary).not.toContain('https://');
  });
  it('uses the trusted failed install outcome when the commit adapter never ran', () => {
    const f = fixture();
    expect(summaryInProcess(f, { PREPARE_INSTALL_OUTCOME: 'failure' })).toBe(0);
    const summary = readFileSync(f.summary, 'utf8');
    expect(summary).toContain('Last observed phase: dependencies');
    expect(summary).toContain('Process result: unknown');
    expect(summary).toContain('Candidate: none');
  });
  it('uses the trusted failed build outcome in the compiled job without an adapter receipt', () => {
    const f = fixture();
    expect(summaryInProcess(f, { GITHUB_JOB: 'prepare-compiled-files', PREPARE_BUILD_OUTCOME: 'failure' })).toBe(0);
    expect(readFileSync(f.summary, 'utf8')).toContain('Last observed phase: build and validation');
  });
  it('fails with a bounded message if the Job Summary cannot be written', () => {
    const f = fixture(); const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try { expect(summaryInProcess(f, { GITHUB_STEP_SUMMARY: f.runner })).toBe(1); }
    finally { error.mockRestore(); }
  });
});

describe('release preparation Git adapter', () => {
  it('release-prep-C11: only the version file enters the prepared commit', () => {
    const f = fixture(); writeFileSync(path.join(f.checkout, 'unrelated.txt'), 'unrelated\n');
    expect(run(f).status).toBe(0);
    expect(git(f.checkout, 'show', '--format=', '--name-only', 'HEAD')).toBe('package.json');
  });
  it('release-prep-C12: a successful commit pushes once and proves its remote SHA', () => {
    const f = fixture(); expect(run(f).status).toBe(0);
    const candidate = git(f.checkout, 'rev-parse', 'HEAD');
    expect(candidate).not.toBe(f.source);
    expect(remoteHead(f)).toBe(candidate);
    expect(readFileSync(f.output, 'utf8')).toBe(`candidate-sha=${candidate}\n`);
    expect(receipt(f)).toMatchObject({ candidate: 'ready', localSha: candidate, reason: 'ready' });
  });
  it('an empty version diff still invokes the hook before publishing a new candidate SHA', () => {
    const f = fixture();
    writeFileSync(path.join(f.checkout, 'package.json'), '{"version":"1.0.0"}\n');
    const observed = path.join(f.runner, 'hook-invoked');
    installSuccessfulCommitHook(f, 'printf \'verified\\n\' > "$RUNNER_TEMP/hook-invoked"\n');
    expect(run(f).status).toBe(0);
    expect(readFileSync(observed, 'utf8')).toBe('verified\n');
    expect(remoteHead(f)).not.toBe(f.source);
    expect(receipt(f)).toMatchObject({ candidate: 'ready', localSha: remoteHead(f) });
    expect(git(f.checkout, 'show', '--format=', '--name-only', 'HEAD')).toBe('');
  });
  it('an empty compiled diff still invokes the hook before publishing a new candidate SHA', () => {
    const f = fixture();
    writeFileSync(path.join(f.checkout, 'package.json'), '{"version":"1.0.0"}\n');
    const observed = path.join(f.runner, 'hook-invoked');
    installSuccessfulCommitHook(f, 'printf \'verified\\n\' > "$RUNNER_TEMP/hook-invoked"\n');
    expect(run(f, { GITHUB_JOB: 'prepare-compiled-files' }, 'compiled').status).toBe(0);
    expect(readFileSync(observed, 'utf8')).toBe('verified\n');
    expect(remoteHead(f)).not.toBe(f.source);
    expect(readFileSync(path.join(f.runner, 'copilot-preparation-1201-1-prepare-compiled-files.json'), 'utf8')).toContain('"candidate":"ready"');
  });
  it('a failing hook on an empty diff cannot publish a candidate', () => {
    const f = fixture();
    writeFileSync(path.join(f.checkout, 'package.json'), '{"version":"1.0.0"}\n');
    const file = path.join(f.checkout, '.git', 'hooks', 'pre-commit');
    writeFileSync(file, '#!/bin/sh\nprintf \'%s\\n\' \'{"stage":"build","status":42,"signal":null}\' > "$COPILOT_RELEASE_HOOK_STAGE_PATH"\nexit 42\n'); chmodSync(file, 0o755);
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(f.source);
    expect(receipt(f)).toMatchObject({ stage: 'build', candidate: 'none', reason: 'commit-failed', result: { kind: 'exit', code: 42 } });
    expect(() => readFileSync(f.output)).toThrow();
  });
  it('a missing hook completion receipt cannot prove a candidate even after Git commits', () => {
    const f = fixture();
    rmSync(path.join(f.checkout, '.git', 'hooks', 'pre-commit'));
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(f.source);
    expect(receipt(f)).toMatchObject({ stage: 'commit', candidate: 'partial', reason: 'hook-unproved', result: { kind: 'unknown' } });
    expect(() => readFileSync(f.output)).toThrow();
  });
  it('release-prep-C13: a failed commit cannot push or create candidate proof', () => {
    const f = fixture();
    const file = path.join(f.checkout, '.git', 'hooks', 'pre-commit');
    writeFileSync(file, '#!/bin/sh\nprintf \'%s\\n\' \'{"stage":"build","status":42,"signal":null}\' > "$COPILOT_RELEASE_HOOK_STAGE_PATH"\nexit 42\n');
    chmodSync(file, 0o755);
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(f.source);
    expect(receipt(f)).toMatchObject({ stage: 'build', candidate: 'none', reason: 'commit-failed', result: { kind: 'exit', code: 42 } });
  });
  it('release-prep-C14: a moved source ref blocks preparation', () => {
    const f = fixture();
    git(f.checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', '-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '-qm', 'remote move');
    git(f.checkout, 'push', '-q', 'origin', branch);
    const moved = remoteHead(f);
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(moved);
    expect(receipt(f)).toMatchObject({ candidate: 'none', reason: 'source-moved' });
  });
  it('release-prep-C15: a rejected normal push leaves an unproved local commit', () => {
    const f = fixture(); hook(f, 'pre-receive', 'exit 1');
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(f.source);
    expect(receipt(f)).toMatchObject({ candidate: 'partial', reason: 'push-failed', localSha: git(f.checkout, 'rev-parse', 'HEAD') });
  });
  it('release-prep-C16: missing remote readback cannot count as candidate', () => {
    const f = fixture(); hook(f, 'post-receive', `git update-ref -d refs/heads/${branch}\nexit 0`);
    expect(run(f).status).toBe(1);
    expect(receipt(f)).toMatchObject({ candidate: 'partial', reason: 'remote-unproved' });
  });
  it('release-prep-C25: same-source replay retains the failure then proves a new candidate', () => {
    const f = fixture(); const file = path.join(f.checkout, '.git', 'hooks', 'pre-commit');
    writeFileSync(file, '#!/bin/sh\nexit 1\n'); chmodSync(file, 0o755);
    expect(run(f).status).toBe(1);
    const failure = receipt(f); expect(failure.candidate).toBe('none');
    installSuccessfulCommitHook(f);
    expect(run(f).status).toBe(0);
    expect(remoteHead(f)).toBe(git(f.checkout, 'rev-parse', 'HEAD'));
    expect(failure.reason).toBe('commit-failed');
  });
  it('release-prep-C26: a partial remote publication cannot create a duplicate candidate', () => {
    const f = fixture();
    expect(run(f, { GITHUB_OUTPUT: f.runner }).status).toBe(1);
    const published = remoteHead(f);
    expect(receipt(f)).toMatchObject({ candidate: 'partial', localSha: published });
    expect(run(f).status).toBe(1);
    expect(remoteHead(f)).toBe(published);
    expect(receipt(f)).toMatchObject({ candidate: 'none', reason: 'source-moved' });
  });
});

describe('release preparation public summaries', () => {
  const samples = [
    ['release-prep-C17', 'en', { stage: 'source', candidate: 'none' }, ['Last observed phase: source', 'Candidate: none']],
    ['release-prep-C18', 'es', { stage: 'source', candidate: 'none' }, ['Última fase observada: origen', 'Candidato: ninguno']],
    ['release-prep-C19', 'en', { stage: 'tests', result: { status: 42 }, reason: 'commit-failed', candidate: 'none' }, ['tests', 'exit 42', 'Candidate: none']],
    ['release-prep-C20', 'es', { stage: 'tests', result: { status: 42 }, reason: 'commit-failed', candidate: 'none' }, ['pruebas', 'exit 42', 'Candidato: ninguno']],
    ['release-prep-C21', 'en', { stage: 'push', result: { status: 1 }, reason: 'push-failed', candidate: 'partial', localSha: sha }, ['push', 'Candidate: partial', 'do not force-push']],
    ['release-prep-C22', 'es', { stage: 'push', result: { status: 1 }, reason: 'push-failed', candidate: 'partial', localSha: sha }, ['push', 'Candidato: sin verificar', 'no fuerce el push']],
    ['release-prep-C23', 'en', { stage: 'ready', result: { status: 0 }, reason: 'ready', candidate: 'ready', localSha: sha }, ['remote SHA proved', 'Candidate: ready', 'Promotion checks remain required']],
    ['release-prep-C24', 'es', { stage: 'ready', result: { status: 0 }, reason: 'ready', candidate: 'ready', localSha: sha }, ['SHA remoto demostrado', 'Candidato: confirmado', 'controles de promoción']],
  ] as const;
  it.each(samples)('%s: renders the bounded state in %s', (_id, language, value, fragments) => {
    const summary = policy.renderSummary(value, language);
    for (const fragment of fragments) expect(summary).toContain(fragment);
    expect(summary).not.toContain('private token');
  });
});
