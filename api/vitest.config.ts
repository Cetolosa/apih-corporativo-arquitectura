import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: { junit: '../test-results/api-junit.xml' },
    coverage: { provider: 'v8', include: ['src/**/*.ts'], exclude: ['src/http/main.ts', 'src/http/openapi-gen.ts'], reporter: ['text-summary', 'cobertura', 'lcov'], reportsDirectory: '../test-results/cobertura', thresholds: { lines: 62, branches: 60 } },
  },
});
