import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

// Documents a page of the cursor pagination of docs/03: { data, nextCursor }. With
// more than one model, each item is any of them.
export const ApiPageResponse = (...models: [Type, ...Type[]]): MethodDecorator & ClassDecorator => {
  const references = models.map((model) => ({ $ref: getSchemaPath(model) }));

  return applyDecorators(
    ApiExtraModels(...models),
    ApiOkResponse({
      description: 'One page of items.',
      schema: {
        type: 'object',
        required: ['data', 'nextCursor'],
        properties: {
          data: {
            type: 'array',
            items: references.length === 1 ? references[0] : { anyOf: references },
          },
          nextCursor: {
            type: 'string',
            nullable: true,
            description: 'Pass it as ?cursor= to read the next page. null on the last page.',
          },
        },
      },
    }),
  );
};
