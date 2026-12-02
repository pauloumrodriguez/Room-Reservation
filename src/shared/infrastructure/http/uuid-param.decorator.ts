import { Param, ParseUUIDPipe } from '@nestjs/common';

import { RequestValidationError } from './request-validation.error';

// A path id that is not a UUID is a badly written request: 400, in the same format as
// the body errors, before any query reaches the database.
export const UuidParam = (name: string): ParameterDecorator =>
  Param(
    name,
    new ParseUUIDPipe({
      exceptionFactory: () =>
        new RequestValidationError([
          { field: name, code: 'IS_UUID', message: `${name} must be a UUID` },
        ]),
    }),
  );
