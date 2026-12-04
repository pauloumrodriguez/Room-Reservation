// @ts-check

// The layer rules of docs/02, checked on every npm run lint. The specs may reach the
// in-memory test doubles, so the first two rules leave them out.
const SPEC = '\\.spec\\.ts$';

/** @type {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'domain-imports-only-domain',
      comment:
        'The domain is pure TypeScript: it may only use the domain of a module or of shared.',
      severity: 'error',
      from: { path: '^src/(modules/[^/]+|shared)/domain/', pathNot: SPEC },
      to: { path: '^src/', pathNot: '^src/(modules/[^/]+|shared)/domain/' },
    },
    {
      name: 'application-does-not-import-infrastructure',
      comment: 'Use cases talk to the outside world through ports, never through adapters.',
      severity: 'error',
      from: { path: '^src/(modules/[^/]+|shared)/application/', pathNot: SPEC },
      to: { path: '/infrastructure/' },
    },
    {
      name: 'modules-do-not-reach-other-modules-infrastructure',
      comment: 'A module may use the domain, the application and the Nest module of another one.',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: { path: '^src/modules/([^/]+)/infrastructure/', pathNot: '^src/modules/$1/' },
    },
    {
      name: 'no-circular',
      comment: 'A cycle makes two files impossible to understand, or to test, apart.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^src/generated/' },
    // Type-only imports count too: a type from another layer is still a dependency.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
  },
};

export default config;
