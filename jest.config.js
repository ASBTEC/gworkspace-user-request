module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/test/**/*.test.js'],
  // functions/* are separate subprojects with their own package.json,
  // dependencies, and test runner - keep them out of the root suite so
  // `make test` never implicitly depends on `functions/*/node_modules`
  // being installed. See `make functions-test`.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/functions/'],
  collectCoverageFrom: ['src/**/*.js'],
  coverageDirectory: 'coverage',
};
