import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: projectRoot,
  base: '/earth-mars/',
  build: {
    outDir: path.resolve(projectRoot, '../public/earth-mars'),
    emptyOutDir: true,
  },
});
