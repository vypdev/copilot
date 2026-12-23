const fs = require('node:fs');
const path = require('node:path');

const dependencyPaths = [
  'node_modules',
  'node_modules/.pnpm',
  'node_modules/@vercel/ncc',
  'node_modules/typescript',
];

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function fileError(operation, relative, error) {
  const code = typeof error.code === 'string' && /^[A-Z0-9_]{1,24}$/.test(error.code)
    ? error.code : 'unknown';
  return new Error(`build.dependencies.${operation}: ${relative} (${code}). Check checkout access and rerun pnpm install --frozen-lockfile.`);
}

function readLock(file, relative) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`build.dependencies.missing-lock: ${relative} is unavailable. Run pnpm install --frozen-lockfile in this checkout.`);
    }
    throw fileError('read-failed', relative, error);
  }
}

function validateBuildDependencies(root) {
  let checkout;
  try {
    checkout = fs.realpathSync(root);
  } catch (error) {
    throw fileError('checkout-inaccessible', 'checkout', error);
  }
  for (const relative of dependencyPaths) {
    const file = path.join(checkout, relative);
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`build.dependencies.missing: ${relative} is unavailable. Run pnpm install --frozen-lockfile in this checkout.`);
      }
      throw fileError('inspect-failed', relative, error);
    }
    if ((relative === 'node_modules' || relative === 'node_modules/.pnpm') && stat.isSymbolicLink()) {
      throw new Error(`build.dependencies.linked: ${relative} is a link. Unlink it and run pnpm install --frozen-lockfile in this checkout.`);
    }
    let resolved;
    try {
      resolved = fs.realpathSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`build.dependencies.missing: ${relative} has a missing target. Run pnpm install --frozen-lockfile in this checkout.`);
      }
      throw fileError('resolve-failed', relative, error);
    }
    if (!inside(checkout, resolved)) {
      throw new Error(`build.dependencies.external: ${relative} resolves outside this checkout. Run pnpm install --frozen-lockfile with checkout-local dependencies.`);
    }
    let resolvedStat;
    try {
      resolvedStat = fs.statSync(resolved);
    } catch (error) {
      throw fileError('inspect-failed', relative, error);
    }
    if (!resolvedStat.isDirectory()) {
      throw new Error(`build.dependencies.invalid: ${relative} is not a directory. Run pnpm install --frozen-lockfile in this checkout.`);
    }
  }

  const projectLock = path.join(checkout, 'pnpm-lock.yaml');
  const installedLock = path.join(checkout, 'node_modules/.pnpm/lock.yaml');
  const project = readLock(projectLock, 'pnpm-lock.yaml');
  const installed = readLock(installedLock, 'node_modules/.pnpm/lock.yaml');
  if (project !== installed) {
    throw new Error('build.dependencies.stale-lock: installed dependencies do not match pnpm-lock.yaml. Run pnpm install --frozen-lockfile in this checkout.');
  }
}

function runBuildDependencyValidation(root, report) {
  try {
    validateBuildDependencies(root);
    return 0;
  } catch (error) {
    report(error.message);
    return 1;
  }
}

// The process entry is exercised by the build and child-process tests below.
/* istanbul ignore next */
if (require.main === module) {
  process.exitCode = runBuildDependencyValidation(path.resolve(__dirname, '..'), console.error);
}

module.exports = { validateBuildDependencies, runBuildDependencyValidation };
