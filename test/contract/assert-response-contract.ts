import { takeContractViolations } from './record-responses';

// Runs after every integration test file: any response of the file that broke the
// OpenAPI document fails it, listing each distinct violation once.
afterAll(() => {
  const violations = [...new Set(takeContractViolations())];

  if (violations.length > 0) {
    throw new Error(`Responses that break the OpenAPI document:\n${violations.join('\n')}`);
  }
});
