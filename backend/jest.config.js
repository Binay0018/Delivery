export default {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  transform: {},
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  maxWorkers: 1,
  clearMocks: true,
  verbose: true,
};
