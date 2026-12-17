import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
    // DOM tests opt in with a `@vitest-environment jsdom` comment; they run on a YouTube URL.
    environmentOptions: { jsdom: { url: 'https://www.youtube.com/' } },
    setupFiles: ['tests/setup/chrome-mock.ts'],
    restoreMocks: true,
  },
});
