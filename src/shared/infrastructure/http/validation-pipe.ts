import { ValidationPipe, type ValidationError } from '@nestjs/common';

import { type FieldError, RequestValidationError } from './request-validation.error';

const CODE_BY_CONSTRAINT: Readonly<Record<string, string>> = {
  whitelistValidation: 'UNKNOWN_FIELD',
};

// Validates bodies and queries against their DTO classes. Fields the DTO does not
// declare are refused, so a client can never send companyId or role on its own.
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => new RequestValidationError(fieldErrorsOf(errors)),
  });
}

function fieldErrorsOf(errors: readonly ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath + error.property;
    const own = Object.entries(error.constraints ?? {}).map(([constraint, message]) => ({
      field,
      code: codeOf(constraint),
      message,
    }));

    return [...own, ...fieldErrorsOf(error.children ?? [], `${field}.`)];
  });
}

// isEmail becomes IS_EMAIL, minLength becomes MIN_LENGTH.
function codeOf(constraint: string): string {
  return (
    CODE_BY_CONSTRAINT[constraint] ??
    constraint.replaceAll(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()
  );
}
