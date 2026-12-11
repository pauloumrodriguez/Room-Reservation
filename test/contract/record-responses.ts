import type { IncomingMessage, ServerResponse } from 'node:http';

import type { INestApplication } from '@nestjs/common';

import { buildOpenApiDocument } from '../../src/shared/infrastructure/http/openapi/openapi-document';
import { ResponseContract } from './response-contract';

const violations: string[] = [];

// Watches every response the app sends and keeps those that break the OpenAPI
// document. The test that made the request still gets the response untouched;
// assert-response-contract.ts fails the file at the end if anything was kept.
// Call it before configureApp, so it also sees what a middleware of the app answers
// by itself. The document is read on the first request, when the app has its routes.
export function recordResponsesAgainstContract(app: INestApplication): void {
  let contract: ResponseContract | undefined;

  app.use(
    (
      request: IncomingMessage & { originalUrl?: string },
      response: ServerResponse,
      next: () => void,
    ) => {
      const chunks: Buffer[] = [];
      const keep = (chunk: unknown): void => {
        if (typeof chunk === 'string' || chunk instanceof Buffer) {
          chunks.push(Buffer.from(chunk));
        }
      };
      const write = response.write.bind(response) as (...args: unknown[]) => boolean;
      const end = response.end.bind(response) as (...args: unknown[]) => ServerResponse;

      response.write = ((...args: unknown[]) => {
        keep(args[0]);
        return write(...args);
      }) as ServerResponse['write'];
      response.end = ((...args: unknown[]) => {
        keep(args[0]);
        return end(...args);
      }) as ServerResponse['end'];

      response.on('finish', () => {
        const contentType = response.getHeader('content-type');

        contract ??= new ResponseContract(buildOpenApiDocument(app));
        violations.push(
          ...contract.check({
            method: request.method ?? '',
            path: request.originalUrl ?? request.url ?? '',
            status: response.statusCode,
            contentType: typeof contentType === 'string' ? contentType : undefined,
            body: Buffer.concat(chunks).toString('utf8'),
            headers: response.getHeaders(),
          }),
        );
      });

      next();
    },
  );
}

export function takeContractViolations(): string[] {
  return violations.splice(0);
}
