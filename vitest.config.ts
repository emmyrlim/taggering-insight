import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so unit tests do not start the TanStack Start and Nitro plugins.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['test/**/*.test.ts'] },
})
