import type { OutgoingHttpHeaders } from 'node:http';

import type { OpenAPIObject } from '@nestjs/swagger';
import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';

export interface ObservedResponse {
  method: string;
  path: string;
  status: number;
  contentType: string | undefined;
  body: string;
  // As Node gives them: the names in lower case.
  headers?: OutgoingHttpHeaders;
}

interface DocumentedHeader {
  $ref?: string;
  required?: boolean;
  schema?: { type?: string };
}

interface DocumentedResponse {
  content?: Record<string, { schema?: unknown }>;
  headers?: Record<string, DocumentedHeader>;
}

interface Route {
  method: string;
  template: string;
  pattern: RegExp;
  fixedSegments: number;
  responses: Record<string, DocumentedResponse>;
}

const DOCUMENT_ID = 'openapi.json';
const HEADER_REFERENCE = '#/components/headers/';
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const INTEGER = /^\d+$/;

// Checks a real response against the OpenAPI document: the route and the status must
// be documented, the content type must be the documented one, the body must match its
// schema, and the headers the document requires must be there. Answers the violations
// it finds, one line each.
export class ResponseContract {
  private readonly ajv: Ajv;
  private readonly routes: Route[];
  private readonly sharedHeaders: Record<string, DocumentedHeader>;
  private readonly validators = new Map<string, ValidateFunction>();

  constructor(document: OpenAPIObject) {
    this.ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(this.ajv);
    this.ajv.addSchema({ $id: DOCUMENT_ID, components: toJsonSchema(document.components ?? {}) });
    this.routes = routesOf(document);
    this.sharedHeaders = (document.components?.headers ?? {}) as Record<string, DocumentedHeader>;
  }

  check(response: ObservedResponse): string[] {
    const path = response.path.split('?')[0] ?? '';
    const route = this.routeFor(response.method, path);

    if (route === undefined) {
      const isApi = path.startsWith('/api/') || this.routes.some((r) => r.pattern.test(path));

      return isApi && response.status !== 404
        ? [`${response.method} ${path} ${String(response.status)}: route not documented`]
        : [];
    }

    const where = `${route.method} ${route.template} ${String(response.status)}`;
    const documented = route.responses[String(response.status)];

    if (documented === undefined) {
      return [`${where}: status not documented`];
    }

    return [
      ...this.checkHeaders(where, documented, response.headers ?? {}),
      ...this.checkBody(where, documented, response),
    ];
  }

  // A header the document requires must come, and one it calls an integer must be one.
  private checkHeaders(
    where: string,
    documented: DocumentedResponse,
    headers: OutgoingHttpHeaders,
  ): string[] {
    return Object.entries(documented.headers ?? {}).flatMap(([name, header]) => {
      const { required, schema } =
        header.$ref === undefined
          ? header
          : (this.sharedHeaders[header.$ref.replace(HEADER_REFERENCE, '')] ?? {});
      const value = headers[name.toLowerCase()];

      if (value === undefined) {
        return required === true ? [`${where}: header ${name} is missing`] : [];
      }

      return schema?.type === 'integer' && !INTEGER.test(String(value))
        ? [`${where}: header ${name} is not an integer`]
        : [];
    });
  }

  private checkBody(
    where: string,
    documented: DocumentedResponse,
    response: ObservedResponse,
  ): string[] {
    const contents = documented.content ?? {};

    if (response.body === '') {
      return [];
    }

    if (Object.keys(contents).length === 0) {
      return [`${where}: body not documented`];
    }

    const mediaType = (response.contentType ?? '').split(';')[0]?.trim() ?? '';
    const content = contents[mediaType];

    if (content === undefined) {
      return [`${where}: content type ${mediaType} not documented`];
    }

    const validate = this.validatorFor(`${where} ${mediaType}`, content.schema);

    return validate(JSON.parse(response.body))
      ? []
      : (validate.errors ?? [])
          .filter(isNotNullableNoise)
          .map((error) => `${where}: ${describe(error)}`);
  }

  private routeFor(method: string, path: string): Route | undefined {
    return this.routes.find((route) => route.method === method && route.pattern.test(path));
  }

  private validatorFor(key: string, schema: unknown): ValidateFunction {
    const cached = this.validators.get(key);

    if (cached !== undefined) {
      return cached;
    }

    const validate = this.ajv.compile(toJsonSchema(schema) as object);
    this.validators.set(key, validate);

    return validate;
  }
}

// Routes with more fixed segments first, so /things/mine wins over /things/{thingId}.
function routesOf(document: OpenAPIObject): Route[] {
  return Object.entries(document.paths)
    .flatMap(([template, item]) =>
      HTTP_METHODS.flatMap((method) => {
        const operation = item[method];

        if (operation === undefined) {
          return [];
        }

        const segments = template.split('/');
        const pattern = segments
          .map((segment) => (/^\{.+\}$/.test(segment) ? '[^/]+' : escape(segment)))
          .join('/');

        return [
          {
            method: method.toUpperCase(),
            template,
            pattern: new RegExp(`^${pattern}$`),
            fixedSegments: segments.filter((segment) => !segment.startsWith('{')).length,
            responses: operation.responses as Route['responses'],
          },
        ];
      }),
    )
    .sort((a, b) => b.fixedSegments - a.fixedSegments);
}

// OpenAPI 3.0 schemas are almost JSON Schema. Two things change: a $ref to the
// components points into the document Ajv holds, and nullable becomes "or null",
// which also covers a nullable allOf of a $ref.
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(toJsonSchema);
  }

  if (typeof node !== 'object' || node === null) {
    return node;
  }

  const converted: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') {
      converted[key] = `${DOCUMENT_ID}${value}`;
    } else if (key !== 'nullable') {
      converted[key] = toJsonSchema(value);
    }
  }

  return 'nullable' in node && node.nullable === true
    ? { anyOf: [converted, { type: 'null' }] }
    : converted;
}

function escape(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A nullable value that is wrong fails both branches of its "or null": the error of
// the real schema says what is wrong, so the anyOf and the "must be null" are noise.
function isNotNullableNoise(error: ErrorObject): boolean {
  return error.keyword !== 'anyOf' && !(error.keyword === 'type' && error.params.type === 'null');
}

function describe(error: ErrorObject): string {
  return `${error.instancePath === '' ? '(body)' : error.instancePath} ${error.message ?? 'is not valid'}`;
}
