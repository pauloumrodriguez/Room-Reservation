import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { DomainError } from '../../domain/domain-error';
import { STATUS_BY_ERROR_CODE } from './error-statuses';

// Every *.error.ts under src/modules must have an HTTP status, or the API would
// answer 500 for a rule it knows about. This test fails as soon as one is missing.
function domainErrorFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.error.ts'))
    .map((entry) => join(entry.parentPath, entry.name));
}

async function domainErrorsIn(file: string): Promise<DomainError[]> {
  const exports: unknown = await import(file);

  return Object.values(exports as Record<string, unknown>).flatMap((value) =>
    typeof value === 'function' && value.prototype instanceof DomainError
      ? [new (value as new () => DomainError)()]
      : [],
  );
}

describe('STATUS_BY_ERROR_CODE', () => {
  it('has a status for every domain error of the modules', async () => {
    const files = domainErrorFiles(join(__dirname, '../../../modules'));
    const errors = (await Promise.all(files.map(domainErrorsIn))).flat();

    expect(errors.length).toBeGreaterThan(0);

    const missing = errors
      .map((error) => error.code)
      .filter((code) => !(code in STATUS_BY_ERROR_CODE));

    expect(missing).toEqual([]);
  });
});
