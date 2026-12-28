import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      'monaco-editor/esm/vs': fileURLToPath(
        new URL('./node_modules/monaco-editor/esm/vs', import.meta.url)
      ),
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 3500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              priority: 30,
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: 'vendor-markdown',
              priority: 20,
              test: /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|micromark|mdast-|unist-|unified|vfile|hast-)[\\/]/,
            },
            {
              name: 'vendor-icons',
              priority: 20,
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
            },
            {
              name: 'vendor-monaco',
              priority: 10,
              includeDependenciesRecursively: false,
              test: /[\\/]node_modules[\\/](monaco-editor|@monaco-editor)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
});
