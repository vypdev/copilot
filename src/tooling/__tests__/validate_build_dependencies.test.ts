import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const script = resolve(__dirname, '../../../scripts/validate-build-dependencies.cjs');
const filesystem = require('node:fs') as typeof import('node:fs');
const { validateBuildDependencies, runBuildDependencyValidation } = require(script) as {
  validateBuildDependencies: (root: string) => void;
  runBuildDependencyValidation: (root: string, report: (message: string) => void) => number;
};

const roots: string[] = [];

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'copilot-build-dependencies-'));
  roots.push(root);
  return root;
}

function linkDirectory(target: string, link: string): void {
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

function localPnpmLayout(): string {
  const root = temporaryRoot();
  const store = join(root, 'node_modules', '.pnpm');
  const ncc = join(store, '@vercel+ncc@0.36.1', 'node_modules', '@vercel', 'ncc');
  const typescript = join(store, 'typescript@5.9.3', 'node_modules', 'typescript');
  mkdirSync(ncc, { recursive: true });
  mkdirSync(typescript, { recursive: true });
  linkDirectory(ncc, join(root, 'node_modules', '@vercel', 'ncc'));
  linkDirectory(typescript, join(root, 'node_modules', 'typescript'));
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'locked dependencies\n');
  writeFileSync(join(store, 'lock.yaml'), 'locked dependencies\n');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('build dependency layout', () => {
  it('accepts a checkout-local pnpm store and matching installed lockfile', () => {
    expect(() => validateBuildDependencies(localPnpmLayout())).not.toThrow();
  });

  it('rejects a node_modules link to another checkout before bundling', () => {
    const shared = localPnpmLayout();
    const root = temporaryRoot();
    writeFileSync(join(root, 'pnpm-lock.yaml'), 'locked dependencies\n');
    linkDirectory(join(shared, 'node_modules'), join(root, 'node_modules'));

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.linked: node_modules');
  });

  it('rejects a virtual store link to another checkout', () => {
    const shared = localPnpmLayout();
    const root = localPnpmLayout();
    const store = join(root, 'node_modules', '.pnpm');
    rmSync(store, { recursive: true, force: true });
    linkDirectory(join(shared, 'node_modules', '.pnpm'), store);

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.linked: node_modules/.pnpm');
  });

  it('rejects an ncc package resolved outside the checkout', () => {
    const root = localPnpmLayout();
    const external = temporaryRoot();
    const link = join(root, 'node_modules', '@vercel', 'ncc');
    rmSync(link);
    linkDirectory(external, link);

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.external: node_modules/@vercel/ncc');
  });

  it('rejects a package path that is a file', () => {
    const root = localPnpmLayout();
    const link = join(root, 'node_modules', 'typescript');
    rmSync(link, { recursive: true, force: true });
    writeFileSync(link, 'not a directory');

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.invalid: node_modules/typescript');
  });

  it('identifies an installed lockfile that does not match the project', () => {
    const root = localPnpmLayout();
    writeFileSync(join(root, 'node_modules', '.pnpm', 'lock.yaml'), 'older dependencies\n');

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.stale-lock');
  });

  it('identifies a missing installed lockfile', () => {
    const root = localPnpmLayout();
    rmSync(join(root, 'node_modules', '.pnpm', 'lock.yaml'));

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.missing-lock');
  });

  it('accepts a Windows checkout with CRLF lockfile lines', () => {
    const root = localPnpmLayout();
    writeFileSync(join(root, 'pnpm-lock.yaml'), 'locked dependencies\r\n');

    expect(() => validateBuildDependencies(root)).not.toThrow();
  });

  it('reports a dangling package link without exposing its absolute path', () => {
    const root = localPnpmLayout();
    const link = join(root, 'node_modules', '@vercel', 'ncc');
    rmSync(link, { recursive: true, force: true });
    linkDirectory(join(root, 'missing-ncc'), link);

    try {
      validateBuildDependencies(root);
      throw new Error('expected missing package target');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('build.dependencies.missing: node_modules/@vercel/ncc');
      expect(message).not.toContain(root);
    }
  });

  it('gives a specific instruction when dependencies have not been installed', () => {
    const root = temporaryRoot();
    try {
      validateBuildDependencies(root);
      throw new Error('expected missing dependencies');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('build.dependencies.missing: node_modules');
      expect(message).toContain('pnpm install --frozen-lockfile');
      expect(message).not.toContain(root);
    }
  });

  it('returns a closed diagnostic without an absolute path on failure', () => {
    const root = temporaryRoot();
    const messages: string[] = [];

    expect(runBuildDependencyValidation(root, message => messages.push(message))).toBe(1);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('build.dependencies.missing: node_modules');
    expect(messages[0]).not.toContain(root);
  });

  it('returns success without reporting an error for a local installation', () => {
    const messages: string[] = [];

    expect(runBuildDependencyValidation(localPnpmLayout(), message => messages.push(message))).toBe(0);
    expect(messages).toEqual([]);
  });

  it('fails as a CLI before build when node_modules points to another checkout', () => {
    const shared = localPnpmLayout();
    const root = temporaryRoot();
    const entry = join(root, 'scripts', 'validate-build-dependencies.cjs');
    mkdirSync(dirname(entry), { recursive: true });
    copyFileSync(script, entry);
    linkDirectory(join(shared, 'node_modules'), join(root, 'node_modules'));

    const child = spawnSync(process.execPath, [entry], { encoding: 'utf8' });
    expect(child.status).toBe(1);
    expect(child.stdout).toBe('');
    expect(child.stderr).toContain('build.dependencies.linked: node_modules');
    expect(child.stderr).not.toContain(root);
    expect(child.stderr).not.toContain('at validateBuildDependencies');
  });

  it('reports an unexpected directory inspection error without a full path', () => {
    const root = localPnpmLayout();
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const spy = jest.spyOn(filesystem, 'lstatSync').mockImplementationOnce(() => { throw failure; });
    try {
      expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.inspect-failed: node_modules (EACCES)');
    } finally {
      spy.mockRestore();
    }
  });

  it('reports an unexpected link resolution error without a full path', () => {
    const root = localPnpmLayout();
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const spy = jest.spyOn(filesystem, 'realpathSync')
      .mockReturnValueOnce(root)
      .mockImplementationOnce(() => { throw failure; });
    try {
      expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.resolve-failed: node_modules (EACCES)');
    } finally {
      spy.mockRestore();
    }
  });

  it('reports an inaccessible checkout with its closed code', () => {
    const root = temporaryRoot();
    rmSync(root, { recursive: true, force: true });

    expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.checkout-inaccessible: checkout (ENOENT)');
  });

  it('reports an unexpected package type inspection error', () => {
    const root = localPnpmLayout();
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const spy = jest.spyOn(filesystem, 'statSync').mockImplementationOnce(() => { throw failure; });
    try {
      expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.inspect-failed: node_modules (EACCES)');
    } finally {
      spy.mockRestore();
    }
  });

  it('reports an unreadable lockfile without including the path', () => {
    const root = localPnpmLayout();
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const spy = jest.spyOn(filesystem, 'readFileSync').mockImplementationOnce(() => { throw failure; });
    try {
      expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.read-failed: pnpm-lock.yaml (EACCES)');
    } finally {
      spy.mockRestore();
    }
  });

  it('does not echo an unexpected filesystem error code', () => {
    const root = localPnpmLayout();
    const failure = Object.assign(new Error('private path'), { code: 'private/path' });
    const spy = jest.spyOn(filesystem, 'lstatSync').mockImplementationOnce(() => { throw failure; });
    try {
      expect(() => validateBuildDependencies(root)).toThrow('build.dependencies.inspect-failed: node_modules (unknown)');
    } finally {
      spy.mockRestore();
    }
  });
});
