import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Deterministic, non-secret values so the app can boot without a real project.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      SUPABASE_JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-chars-long',
      CORS_ORIGINS: 'http://localhost:5173',
      // Tests flip roles/flags between requests: disable the auth cache and
      // keep credential rate limits out of the way (they are tested separately).
      AUTH_CACHE_TTL_MS: '0',
      AUTH_RATE_LIMIT_MAX: '1000',
      OTP_RATE_LIMIT_MAX: '1000',
    },
    // Each test file gets a fresh module graph, so mocks never leak between files.
    isolate: true,
    restoreMocks: true,
  },
});
