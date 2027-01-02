import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { formatSourceSnapshotFixtureHost, sampleSourceSnapshotFixtureHost, summarizeSourceSnapshotFixtureHost } from './source_snapshot_fixture_host_diagnostics';
import type { FixtureHostSummary } from './source_snapshot_fixture_host_diagnostics';
import { AgentExecutionPlanner } from '../agent_execution_planner';
import { getAgentRuntimeManifestEntry } from '../agent_runtime_manifest';
import { makeWindowsRuntimePathPrivate } from '../windows_runtime_acl';
import type { AgentProvider } from '../../../domain/agent';
import type { AgentSourceSnapshot } from '../../../domain/agent_source_snapshot';
import { sddConsistencyFixture } from '../../../testing/sdd_consistency_fixture';

const fixtureGitTimeoutMs = 15_000;
// C22 alone repacks real objects; allow Linux coverage contention without widening production Git deadlines.
const fixtureRepackTimeoutMs = 45_000;
const fixtureGitOperations = new Set(['init', 'config', 'add', 'commit', 'rev-parse', 'update-index',
    'checkout', 'status', 'worktree', 'branch', 'repack', 'prune-packed', 'cat-file', 'replace', 'hash-object',
    'remote', 'push', 'ls-remote']);

function fixtureGitOperation(args: readonly string[]): string {
    let commandIndex = 0;
    while (args[commandIndex] === '-c') commandIndex += 2;
    const candidate = args[commandIndex];
    return fixtureGitOperations.has(candidate) ? candidate : 'unknown';
}

const fixtureGitBudgetMs = (args: readonly string[]) =>
    fixtureGitOperation(args) === 'repack' ? fixtureRepackTimeoutMs : fixtureGitTimeoutMs;

/** Keep subprocess errors serializable and identify only a reviewed Git operation. */
export function sourceSnapshotFixtureGitFailure(
    args: readonly string[], cause: unknown, diagnostics?: { elapsedMs: number; host: FixtureHostSummary },
): Error {
    const operation = fixtureGitOperation(args);
    const details = typeof cause === 'object' && cause !== null ? cause as { code?: unknown; status?: unknown } : {};
    const timedOut = details.code === 'ETIMEDOUT';
    const status = Number.isSafeInteger(details.status) && Number(details.status) >= 0 && Number(details.status) <= 255
        ? ` (exit ${details.status})` : '';
    const elapsed = diagnostics && Number.isFinite(diagnostics.elapsedMs)
        ? ` (observed ${Math.min(60_000, Math.max(0, Math.round(diagnostics.elapsedMs))) / 1000} seconds; ${formatSourceSnapshotFixtureHost(diagnostics.host)})` : '';
    return new Error(`Source snapshot fixture Git ${operation} ${timedOut ? `timed out after ${fixtureGitBudgetMs(args) / 1000} seconds${elapsed}` : `failed${status}`}.`);
}

/** Retry short-lived fixture teardown races while surfacing exhausted or unrelated errors. */
export function cleanupSourceSnapshotFixtureDirectory(directory: string, remove: typeof rmSync = rmSync): void {
    remove(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 });
}

/** Native local-only fixture. Never invokes a provider, network, hooks or a task checkout mutation. */
export function sourceSnapshotFixture(withSdd = false) {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'copilot-source-context-fixture-')));
    const root = join(directory, 'anchor'), hooks = join(directory, 'hooks');
    mkdirSync(root); mkdirSync(hooks);
    const git = (...args: string[]) => {
        const init = fixtureGitOperation(args) === 'init';
        const before = init ? sampleSourceSnapshotFixtureHost() : null;
        const started = performance.now();
        try {
            return execFileSync('git', ['-c', `core.hooksPath=${hooks}`, ...args], {
                cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: fixtureGitBudgetMs(args),
                env: { ...process.env, GIT_CONFIG_GLOBAL: join(directory, 'empty.config'), GIT_CONFIG_NOSYSTEM: '1' },
            }).trim();
        } catch (cause) {
            const elapsedMs = performance.now() - started;
            const timedOut = typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'ETIMEDOUT';
            const diagnostics = before && timedOut ? {
                elapsedMs, host: summarizeSourceSnapshotFixtureHost(before, sampleSourceSnapshotFixtureHost()),
            } : undefined;
            throw sourceSnapshotFixtureGitFailure(args, cause, diagnostics);
        }
    };
    writeFileSync(join(directory, 'empty.config'), '');
    git('init', '--quiet'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test');
    writeFileSync(join(root, 'README.md'), '# Bootstrap\n'); git('add', '.'); git('commit', '-qm', 'bootstrap');
    const anchor = git('rev-parse', 'HEAD');
    const files: Record<string, Buffer> = {
        '.gitattributes': Buffer.from('*.txt text eol=crlf ident\nhidden.txt export-ignore\nsubst.txt export-subst\n'),
        'raw.txt': Buffer.from('raw\r\n$Id$\r\n'), 'hidden.txt': Buffer.from('tracked, never omitted\n'),
        'subst.txt': Buffer.from('$Format:%H$\n'), 'nested/é-model.bin': Buffer.from([0, 255, 13, 10, 128]),
        'scripts/check.sh': Buffer.from('#!/bin/sh\nexit 0\n'),
    };
    if (withSdd) {
        Object.assign(files, {
            // Publication uses a real checkout: keep this fixture's plumbing-written CRLF blob checkout-stable.
            '.gitattributes': Buffer.from('* -text -ident -filter -working-tree-encoding\n'),
            'specs/README.md': Buffer.from('# Specification standard\n'), 'specs/_template.md': Buffer.from('# Canonical template\n'),
            'specs/payments.md': Buffer.from(sddConsistencyFixture('payments-baseline', 'specs/payments.md', 'update')),
            'docs/payments.mdx': Buffer.from('# Payment guide\n'), 'src/index.ts': Buffer.from('export const value=1;\n'),
            'src/index.test.ts': Buffer.from('export const fixture=true;\n'),
            'specs/catalog.json': Buffer.from(JSON.stringify({ version: 1, capabilities: [{ id: 'payments', title: 'Payments', status: 'proposed',
                scope: 'Payment behavior', owner: 'Maintainers', lastVerified: '2026-11-02', specs: ['specs/payments.md'], workflows: [],
                entrypoints: ['src/index.ts'], code: ['src/index.ts'], tests: ['src/index.test.ts'], documentation: ['docs/payments.mdx'] }] }) + '\n'),
        });
    }
    for (const [path, value] of Object.entries(files)) {
        const components = path.split('/'); components.pop();
        mkdirSync(join(root, ...components), { recursive: true }); writeFileSync(join(root, path), value);
    }
    git('-c', 'core.autocrlf=false', '-c', 'core.attributesfile=', 'add', '.');
    // Write blob bytes directly into the index, bypassing even fixture attributes.
    for (const [path, value] of Object.entries(files)) {
        let id: string;
        try {
            id = execFileSync('git', ['hash-object', '-w', '--stdin'], {
                cwd: root, input: value, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: fixtureGitTimeoutMs,
            }).trim();
        } catch (cause) {
            throw sourceSnapshotFixtureGitFailure(['hash-object'], cause);
        }
        git('update-index', '--cacheinfo', path === 'scripts/check.sh' ? '100755' : '100644', id, path);
    }
    git('commit', '-qm', 'selected source'); const selected = git('rev-parse', 'HEAD');
    git('checkout', '--detach', '--force', anchor);
    const executable = join(directory, process.platform === 'win32' ? 'node.exe' : 'agent');
    if (process.platform === 'win32') { copyFileSync(process.execPath, executable); makeWindowsRuntimePathPrivate(directory, true); makeWindowsRuntimePathPrivate(executable, false); }
    else { writeFileSync(executable, '#!/bin/sh\nexit 0\n'); chmodSync(executable, 0o700); }
    const source: AgentSourceSnapshot = Object.freeze({ kind: 'pre-branch-sdd', phase: 'analysis', baseSha: selected });
    const planner = (provider: AgentProvider = 'codex') => new AgentExecutionPlanner({ resolveWorkspace: () => root,
        resolveExecutable: () => executable, readVersion: () => getAgentRuntimeManifestEntry(provider).reviewedVersion });
    const prepare = (provider: AgentProvider = 'codex', timeoutMs = 30_000) => planner(provider).prepare({
        configuration: { provider, model: 'fixture-model' }, capability: 'findings', prompt: 'Read immutable source.',
        timeoutMs, cwd: root, sourceSnapshot: source,
    });
    const outerFacts = () => ({ head: git('rev-parse', 'HEAD'), status: git('status', '--porcelain'),
        index: createHash('sha256').update(readFileSync(join(root, '.git', 'index'))).digest('hex'), worktrees: git('worktree', 'list', '--porcelain') });
    return { directory, root, hooks, git, anchor, selected, files, source, executable, planner, prepare, outerFacts,
        cleanup: () => cleanupSourceSnapshotFixtureDirectory(directory) };
}
