import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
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
        'src/ContextMenu.tsx',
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
