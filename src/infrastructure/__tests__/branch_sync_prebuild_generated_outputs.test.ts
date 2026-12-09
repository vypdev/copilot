import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { GitCommitPort } from '../../application/ports/git_ports';
import { SyncBranchUseCase } from '../../application/usecases/branch_sync/sync_branch_use_case';
import { projectBranchSyncContext } from '../../application/usecases/push_single_action_contexts';
import type { Execution } from '../../data/model/execution';
import { BranchSyncWorkspaceAdapter } from '../branch_sync_workspace_adapter';
import { bindBranchSyncWorkspace } from '../composition/push_single_action_capability_port_binding';
import * as logging from '../../application/ports/logging_ports';

const CLI = 'build/cli/index.js';
const ACTION = 'build/github_action/index.js';
const API = 'build/api/index.js';

function fixture(build: (write: (path: string, value: string) => void, git: (args: string[]) => Buffer) => void | number) {
  const root = mkdtempSync(join(tmpdir(), 'copilot-sync-prebuild-'));
  const remote = join(root, 'remote.git');
  const workspace = join(root, 'workspace');
  const config = join(root, 'empty-config');
  writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };
  const gitAt = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (args: string[]) => gitAt(workspace, args);
  const write = (path: string, value: string) => {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), value);
  };
  gitAt(root, ['init', '--bare', remote]);
  gitAt(root, ['init', '--initial-branch=develop', workspace]);
  const commit = (message: string) => git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-m', message]);
  for (const path of [CLI, ACTION, API]) write(path, 'base\n');
  write('protected.txt', 'base\n');
  git(['add', '.']); commit('base');
  git(['branch', 'feature/42']);
  write(CLI, 'parent\n'); write(ACTION, 'parent\n'); write('protected.txt', 'parent\n');
  git(['add', '.']); commit('parent');
  git(['checkout', 'feature/42']);
  write(CLI, 'child\n'); write(ACTION, 'child\n');
  git(['add', '.']); commit('child');
  git(['remote', 'add', 'origin', remote]);
  git(['push', 'origin', 'develop', 'feature/42']);
  const port = {
    execute: jest.fn(async (program: string, args: string[], options?: { stdout?: (data: Buffer) => void }) => {
      if (program === 'pnpm') {
        expect(args).toEqual(['run', 'build']);
        expect(options).toMatchObject({ untrusted: true, verifyRuntimePrerequisites: true });
        return build(write, git) ?? 0;
      }
      const output = execFileSync(program, args, { cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'] });
      options?.stdout?.(output);
      return 0;
    }),
    fetch: jest.fn(async (branch: string) => { git(['fetch', 'origin', branch]); }),
    stagePaths: jest.fn(async (paths: string[]) => { git(['add', '--', ...paths]); }),
    stageAll: jest.fn(async () => { git(['add', '-A']); }),
    configureAuthor: jest.fn(async (name: string, email: string) => {
      git(['config', 'user.name', name]); git(['config', 'user.email', email]);
    }),
    commit: jest.fn(async (message: string) => { git(['commit', '-m', message]); }),
    push: jest.fn(async (branch: string) => { git(['push', 'origin', branch]); }),
  } as unknown as jest.Mocked<GitCommitPort>;
  return { root, remote, workspace, git, write, port, adapter: new BranchSyncWorkspaceAdapter(port, workspace) };
}

describe('real Git canonical bundle preparation before branch sync path freeze', () => {
  jest.setTimeout(30_000);

  it('runs the configured build through the normal branch sync use case and publishes the verified merge', async () => {
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n'); write(API, 'canonical api\n');
    });
    try {
      const workspace = bindBranchSyncWorkspace(f.adapter, { owner: 'org', repository: 'repo', token: 'fixture' });
      const dependencies = { resolveTarget: async () => ({ issueNumber: 42, conversationNumber: 42,
        parentBranch: 'develop', workingBranch: 'feature/42' }), listOpenDependencies: async () => [] };
      const fixer = { fix: jest.fn(async () => ({ text: 'Source conflicts resolved; Action owns bundles.' })) };
      const authenticatedUser = { getUserDetails: async () => ({ name: 'Fixture', email: 'fixture@example.com' }) };
      const context = projectBranchSyncContext({ owner: 'org', repo: 'repo', tokens: { token: 'fixture' },
        issue: { number: 42 }, pullRequest: { number: -1 }, issueNumber: 42,
        ai: { getAgentConfiguration: () => ({ provider: 'codex', model: 'model' }),
          getBugbotFixVerifyCommands: () => ['pnpm run build'] } } as unknown as Execution);
      const useCase = new SyncBranchUseCase(dependencies, workspace, fixer as never, authenticatedUser as never, f.port);
      const [result] = await useCase.invoke({ context, options: { dryRun: false, useAgent: true } });
      expect(result.errors).toEqual([]);
      expect(fixer.fix).toHaveBeenCalledTimes(1);
      expect(f.port.execute.mock.calls.filter(([program]) => program === 'pnpm')).toHaveLength(2);
      expect(f.port.push).toHaveBeenCalledTimes(1);
      const remoteHead = f.git(['--git-dir', f.remote, 'rev-parse', 'refs/heads/feature/42']).toString().trim();
      expect(remoteHead).toBe(f.git(['rev-parse', 'HEAD']).toString().trim());
      expect(f.git(['show', '--format=%P', '--no-patch', 'HEAD']).toString().trim().split(' ')).toHaveLength(2);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rebuilds the original conflicts and a newly changed canonical bundle, then pushes normally', async () => {
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n'); write(API, 'canonical api\n');
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      expect(prepared).toMatchObject({ kind: 'conflicted', conflictPaths: [CLI, ACTION] });
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true)).resolves.toEqual({ valid: true });
      expect(f.port.stagePaths).toHaveBeenCalledWith([CLI, ACTION, API]);
      expect(readFileSync(join(f.workspace, API), 'utf8')).toBe('canonical api\n');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths)).resolves.toEqual({ valid: true });
      await expect(f.adapter.assertRemoteHeadsUnchanged('develop', prepared.parentSha, 'feature/42', prepared.childSha, 'fixture'))
        .resolves.toEqual({ valid: true });
      const sha = await f.adapter.commitAndPush('feature/42', 'Merge develop', { name: 'Fixture', email: 'fixture@example.com' }, 'fixture');
      expect(f.git(['rev-parse', 'HEAD']).toString().trim()).toBe(sha);
      expect(f.git(['--git-dir', f.remote, 'rev-parse', 'refs/heads/feature/42']).toString().trim()).toBe(sha);
      expect(f.port.push).toHaveBeenCalledWith('feature/42', 'fixture');
      expect(f.git(['status', '--porcelain']).toString()).toBe('');
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a non-canonical path created by the build before trusted staging', async () => {
    const report = jest.spyOn(logging, 'logInfo').mockImplementation(() => undefined);
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n');
      write('private-output.txt', 'unexpected\n');
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true))
        .resolves.toMatchObject({ valid: false, code: 'unexpected-paths' });
      expect(f.port.stagePaths).not.toHaveBeenCalled();
      expect(f.port.push).not.toHaveBeenCalled();
      expect(JSON.stringify(report.mock.calls)).not.toContain('private-output.txt');
    } finally { report.mockRestore(); rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a configured build failure with a closed diagnostic and no staging', async () => {
    const f = fixture(() => { throw new Error('PRIVATE build output'); });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      const result = await f.adapter.validatePreparedMerge(prepared.conflictPaths, true);
      expect(result).toEqual({ valid: false, code: 'generated-bundle-preparation-failed',
        reason: 'Canonical bundle preparation failed.' });
      expect(JSON.stringify(result)).not.toContain('PRIVATE');
      expect(f.port.stagePaths).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a nonzero build exit even when the command runner returns normally', async () => {
    const f = fixture(() => 1);
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true))
        .resolves.toMatchObject({ valid: false, code: 'generated-bundle-preparation-failed' });
      expect(f.port.stagePaths).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a build that changes the Git index itself', async () => {
    const f = fixture((write, git) => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n'); write(API, 'canonical api\n');
      git(['add', '--', API]);
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true))
        .resolves.toMatchObject({ valid: false, code: 'protected-index-changed' });
      expect(f.port.stagePaths).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a non-bundle tracked file changed by the build', async () => {
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n');
      write('protected.txt', 'modified by build\n');
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true))
        .resolves.toMatchObject({ valid: false, code: 'unexpected-paths' });
      expect(f.port.stagePaths).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('retains the old refusal when the build is not configured', async () => {
    const f = fixture(() => { throw new Error('Build must not run'); });
    try {
      const workspace = bindBranchSyncWorkspace(f.adapter, { owner: 'org', repository: 'repo', token: 'fixture' });
      const dependencies = { resolveTarget: async () => ({ issueNumber: 42, conversationNumber: 42,
        parentBranch: 'develop', workingBranch: 'feature/42' }), listOpenDependencies: async () => [] };
      const fixer = { fix: jest.fn(async (_input: { prompt: string }) => ({ text: 'No bundle resolution supplied.' })) };
      const authenticatedUser = { getUserDetails: async () => ({ name: 'Fixture', email: 'fixture@example.com' }) };
      const context = projectBranchSyncContext({ owner: 'org', repo: 'repo', tokens: { token: 'fixture' },
        issue: { number: 42 }, pullRequest: { number: -1 }, issueNumber: 42,
        ai: { getAgentConfiguration: () => ({ provider: 'codex', model: 'model' }),
          getBugbotFixVerifyCommands: () => [] } } as unknown as Execution);
      const useCase = new SyncBranchUseCase(dependencies, workspace, fixer as never, authenticatedUser as never, f.port);
      const [result] = await useCase.invoke({ context, options: { dryRun: false, useAgent: true } });
      expect(result.errors).not.toEqual([]);
      expect(fixer.fix.mock.calls[0]?.[0]?.prompt)
        .toContain('regenerate them with the existing offline repository build before returning');
      expect(f.port.execute.mock.calls.filter(([program]) => program === 'pnpm')).toHaveLength(0);
      expect(f.port.stagePaths).not.toHaveBeenCalled();
      expect(f.port.push).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a staged canonical bundle mutation after the path and index freeze', async () => {
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n'); write(API, 'canonical api\n');
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true)).resolves.toEqual({ valid: true });
      f.write(CLI, 'late mutation\n'); f.git(['add', '--', CLI]);
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths))
        .resolves.toMatchObject({ valid: false, code: 'protected-index-changed' });
      expect(f.port.push).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rejects a later path addition after the canonical outputs are frozen', async () => {
    const f = fixture(write => {
      write(CLI, 'canonical cli\n'); write(ACTION, 'canonical action\n'); write(API, 'canonical api\n');
    });
    try {
      const prepared = await f.adapter.prepare('develop', 'feature/42', 'fixture');
      if (prepared.kind !== 'conflicted') throw new Error('Expected conflicts');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths, true)).resolves.toEqual({ valid: true });
      f.write('private-output.txt', 'late\n');
      await expect(f.adapter.validatePreparedMerge(prepared.conflictPaths))
        .resolves.toMatchObject({ valid: false, code: 'unexpected-paths' });
      expect(f.port.push).not.toHaveBeenCalled();
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });
});
