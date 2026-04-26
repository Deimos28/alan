import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the production bundle resolves assets correctly
  // both at the root of a domain AND at a subpath like
  // https://<user>.github.io/<repo>/. Vite emits `<script src="./assets/…">`
  // etc., which the browser resolves against whatever URL is hosting
  // index.html. Avoids hard-coding the repo name in CI.
  base: './',
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    coverage: {
      provider: 'istanbul',
      reporter: ['text', 'html', 'lcov'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
      },
      exclude: [
        'src/App.tsx',
        'src/NodeTree.tsx',
        'src/ProjectionPanel.tsx',
        'src/SchemaPanel.tsx',
        'src/DerivedColumnsPanel.tsx',
        'src/ExprEditor.tsx',
        'src/SidePanel.tsx',
        'src/TableView.tsx',
        'src/main.tsx',
        'src/renderer.ts',
        'src/test-utils/**',
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
      ],
    },
  },
})
