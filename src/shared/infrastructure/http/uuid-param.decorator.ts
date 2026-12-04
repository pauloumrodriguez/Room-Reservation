import { Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';

import { RequestValidationError } from './request-validation.error';

// A path id that is not a UUID is a badly written request: 400, in the same format as
// the body errors, before any query reaches the database. The OpenAPI document learns
// the format from here, so no route has to repeat it.
export const UuidParam =
  (name: string): ParameterDecorator =>
  (target, propertyKey, index) => {
    Param(
      name,
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new RequestValidationError([
            { field: name, code: 'IS_UUID', message: `${name} must be a UUID` },
          ]),
      }),
    )(target, propertyKey, index);

    const method =
      propertyKey === undefined ? undefined : Object.getOwnPropertyDescriptor(target, propertyKey);

    if (propertyKey !== undefined && method !== undefined) {
      ApiParam({ name, format: 'uuid' })(target, propertyKey, method);
    }
  };
