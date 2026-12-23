import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const { validateBuildDependencies } = require('../../../scripts/validate-build-dependencies.cjs') as {
  validateBuildDependencies: (root: string) => void;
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
});
