/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests', '<rootDir>/../motor-sympla/src'],
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  clearMocks: true,
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@ta-rolando/motor-sympla$': '<rootDir>/tests/support/motorSymplaJestEntry.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};