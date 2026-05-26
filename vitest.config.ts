import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // app uses @/ — point vitest at the app package src
      '@': resolve(import.meta.dirname, 'packages/app/src'),
    },
  },
  test: {
    benchmark: {
      include: ['packages/host/tests/perf/**/*.bench.ts'],
    },
    coverage: {
      exclude: [
        'packages/**/*.test.ts',
        'packages/**/*.test.tsx',
        'packages/**/*.spec.ts',
        'packages/**/*.bench.ts',
        'packages/**/*.d.ts',
        'packages/host/src/main.ts',
        // routes/* are the main.ts split — entrypoint composition, exercised
        // by integration tests but excluded from instrumentation for the same
        // reason main.ts is (HTTP-route registration is thin glue; handler
        // bodies delegate to application/ which is measured).
        'packages/host/src/routes/**',
        'packages/app/src/setupTests.ts',
      ],
      // app/backoffice are SPA packages — their coverage is measured separately
      // via browser-based tests once React Testing Library is wired up (TODO Phase 7.D+).
      include: ['packages/host/src/**/*.ts'],
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        branches: 60,
        functions: 75,
        lines: 73,
        statements: 73,
      },
    },
    // ClusterWorkflowEngine (SingleRunner sharding) creates daemon fibers that survive scope
    // finalization and never terminate naturally — force exit so CI and pre-commit don't hang.
    forceExit: true,
    include: [
      'packages/host/src/**/*.test.ts',
      'packages/host/tests/**/*.spec.ts',
      'packages/host/tests/**/*.unit.test.ts',
      'packages/host/tests/**/*.integration.test.ts',
      'packages/monitor/tests/**/*.unit.test.ts',
      'packages/arch-dsl/tests/**/*.unit.test.ts',
      'packages/app/src/**/*.test.ts',
      'packages/app/src/**/*.test.tsx',
      'packages/backoffice/src/**/*.test.ts',
      'packages/backoffice/src/**/*.test.tsx',
      'packages/design-system/src/**/*.test.ts',
      'packages/design-system/src/**/*.test.tsx',
      'packages/router/tests/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    setupFiles: ['packages/app/src/setupTests.ts', 'packages/backoffice/src/setupTests.ts'],
  },
})
