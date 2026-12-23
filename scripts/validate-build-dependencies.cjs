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

function validateBuildDependencies(root) {
  const checkout = fs.realpathSync(root);
  for (const relative of dependencyPaths) {
    const file = path.join(checkout, relative);
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error(`build.dependencies.missing: ${relative} is unavailable. Run pnpm install --frozen-lockfile in this checkout.`);
    }
    if ((relative === 'node_modules' || relative === 'node_modules/.pnpm') && stat.isSymbolicLink()) {
      throw new Error(`build.dependencies.linked: ${relative} is a link. Unlink it and run pnpm install --frozen-lockfile in this checkout.`);
    }
    let resolved;
    try {
      resolved = fs.realpathSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error(`build.dependencies.missing: ${relative} has a missing target. Run pnpm install --frozen-lockfile in this checkout.`);
    }
    if (!inside(checkout, resolved)) {
      throw new Error(`build.dependencies.external: ${relative} resolves outside this checkout. Run pnpm install --frozen-lockfile with checkout-local dependencies.`);
    }
    if (!fs.statSync(resolved).isDirectory()) {
      throw new Error(`build.dependencies.invalid: ${relative} is not a directory. Run pnpm install --frozen-lockfile in this checkout.`);
    }
  }

  const projectLock = path.join(checkout, 'pnpm-lock.yaml');
  const installedLock = path.join(checkout, 'node_modules/.pnpm/lock.yaml');
  if (!fs.existsSync(projectLock) || !fs.existsSync(installedLock)) {
    throw new Error('build.dependencies.missing-lock: the project or installed pnpm lockfile is unavailable. Run pnpm install --frozen-lockfile in this checkout.');
  }
  const project = fs.readFileSync(projectLock, 'utf8').replace(/\r\n/g, '\n');
  const installed = fs.readFileSync(installedLock, 'utf8').replace(/\r\n/g, '\n');
  if (project !== installed) {
    throw new Error('build.dependencies.stale-lock: installed dependencies do not match pnpm-lock.yaml. Run pnpm install --frozen-lockfile in this checkout.');
  }
}

if (require.main === module) {
  try {
    validateBuildDependencies(path.resolve(__dirname, '..'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateBuildDependencies };
