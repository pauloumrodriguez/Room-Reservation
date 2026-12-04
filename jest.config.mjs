// @ts-check

/** @type {import('ts-jest').TsJestTransformerOptions} */
const tsJestOptions = {
  tsconfig: 'tsconfig.json',
};

/** @type {import('jest').Config} */
const baseProject = {
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: {
    '^.+\\.ts$': ['ts-jest', tsJestOptions],
  },
  // The generated Prisma Client imports its own files with a .js extension.
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};

/** @type {import('jest').Config} */
const config = {
  projects: [
    {
      ...baseProject,
      displayName: 'unit',
      testMatch: ['<rootDir>/src/**/*.spec.ts'],
    },
    {
      ...baseProject,
      displayName: 'e2e',
      testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
    },
    {
      ...baseProject,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'],
      globalSetup: '<rootDir>/test/integration/global-setup.ts',
      setupFilesAfterEnv: ['<rootDir>/test/contract/assert-response-contract.ts'],
    },
  ],
  // Only production code counts: the specs, the test doubles under testing/, the
  // generated Prisma Client and the entry points that only wire things together.
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.spec.ts',
    '!src/**/testing/**',
    '!src/generated/**',
    '!src/main.ts',
    '!src/seed.ts',
    '!src/openapi.ts',
  ],
  coverageDirectory: 'coverage',
  // Measured over the three suites together: the Prisma adapters and the controllers
  // are covered by the integration tests, not by the unit tests.
  coverageThreshold: {
    global: { lines: 95, branches: 85, functions: 95, statements: 95 },
  },
};

export default config;
