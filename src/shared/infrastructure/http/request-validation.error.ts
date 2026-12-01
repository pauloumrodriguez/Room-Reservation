export interface FieldError {
  field?: string;
  code: string;
  message: string;
}

// Thrown by the ValidationPipe when a request body or query does not match its DTO.
export class RequestValidationError extends Error {
  constructor(readonly errors: readonly FieldError[]) {
    super('The request is not valid.');
    this.name = new.target.name;
  }
}
