// Preloaded for every test file. Rate limits use in-process memory unless a test opts in to Redis,
// so tests that import the app never need a Redis connection just to count requests.
process.env.RATE_LIMIT_STORE ??= 'memory';
process.env.JWT_SECRET ??= 'local-test-only';
