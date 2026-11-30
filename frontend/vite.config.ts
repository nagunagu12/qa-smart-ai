import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
    globals: true,
    restoreMocks: true,
    // Several component tests type character by character into large forms; under a fully
    // parallel run they approach the 5 s default, so allow more headroom.
    testTimeout: 15000,
    // More workers than this over-subscribes jsdom on typical laptops and causes timeouts.
    maxWorkers: 4,
  },
});
