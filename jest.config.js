module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  passWithNoTests: true,
  collectCoverageFrom: [
    'src/**/*.ts',
    'scripts/git-hooks/verification-environment.cjs',
    'scripts/git-hooks/pre-commit.cjs',
    'scripts/validate-build-dependencies.cjs',
    'scripts/lib/coverage-receipt-policy.cjs',
    'scripts/coverage-receipt-cli.cjs',
    'scripts/run-coverage-with-receipt.cjs',
    'scripts/git-hooks/release-stage-receipt.cjs',
    'scripts/release-preparation/policy.cjs',
    'scripts/release-preparation/prepare.cjs',
    ...(process.platform === 'win32' ? [] : ['scripts/diagnose-linux-sandbox-prerequisites.cjs']),
    'scripts/lib/linux-sandbox-diagnostic-policy.cjs',
    'issue-admission/index.cjs',
    'deployment-recovery/index.cjs',
    'src/infrastructure/specification_catalog_publication.cjs',
    'src/infrastructure/specification_catalog_validator.cjs',
    'src/domain/specification_catalog_path_policy.cjs',
    'web/src/**/*.ts',
    '!web/src/main.ts',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
    '!src/**/*.test.ts'
  ],
  coverageThreshold: {
    global: {
      lines: 90,
      statements: 90,
      functions: 88,
      branches: 82
    },
    './scripts/git-hooks/pre-commit.cjs': { lines: 100, statements: 100, branches: 100, functions: 100 },
    './scripts/validate-build-dependencies.cjs': { lines: 100, statements: 100, branches: 100, functions: 100 },
    './scripts/lib/linux-sandbox-diagnostic-policy.cjs': { lines: 95, statements: 95, branches: 90, functions: 90 },
    ...(process.platform === 'win32' ? {} : {
      './scripts/diagnose-linux-sandbox-prerequisites.cjs': { lines: 90, statements: 90, branches: 82, functions: 88 }
    }),
    './web/src/': {
      lines: 98,
      statements: 95,
      functions: 100,
      branches: 85
    },
    './src/infrastructure/specification_catalog_publication.cjs': {
      lines: 95,
      statements: 95,
      functions: 90,
      branches: 90
    },
    './src/application/policies/setup_publisher_inventory_review_policy.ts': {
      lines: 100,
      statements: 100,
      functions: 100,
      branches: 100
    },
    './src/infrastructure/setup_publisher_inventory_review_adapter.ts': {
      lines: 95,
      statements: 95,
      functions: 90,
      branches: 90
    }
  },
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary', 'json'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  moduleNameMapper: {
    // @actions/github v8 exposes an ESM Octokit dependency. The published
    // action is bundled by ncc, while Jest exercises this external boundary
    // through explicit mocks and this stable test double.
    '^@actions/github$': '<rootDir>/test-support/actions-github.cjs'
  },
  transform: {
    '^.+\\.ts$': 'ts-jest'
  },
  verbose: true,
  // Self-hosted machines also run live agents. Bound test processes so Vite
  // renderers and terminal child-process fixtures retain CPU and memory.
  maxWorkers: 2,
  ...(process.platform === 'win32' ? {
    // Both Windows jobs cap concurrency. Only service runners recycle workers:
    // recycling also slowed hosted Windows beyond its job timeout.
    ...(process.env.COPILOT_JEST_WINDOWS_SERVICE_COVERAGE === '1'
      ? { workerIdleMemoryLimit: '512MB' } : {})
  } : {})
};
