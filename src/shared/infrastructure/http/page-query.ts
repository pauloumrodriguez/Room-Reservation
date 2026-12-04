import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min, ValidateBy } from 'class-validator';

import type { Page, PageRequest } from '../../application/pagination';
import { decodeCursor, encodeCursor } from './cursor';
import { ToInteger } from './transforms';

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

export interface PageResponse<T> {
  data: T[];
  nextCursor: string | null;
}

const IsCursor = (): PropertyDecorator =>
  ValidateBy({
    name: 'isCursor',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && decodeCursor(value) !== undefined,
      defaultMessage: () => 'cursor must be the nextCursor of a previous page',
    },
  });

// ?limit= and ?cursor= of every list route. Query DTOs extend it with their filters.
export class PageQuery {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_PAGE_LIMIT,
    default: DEFAULT_PAGE_LIMIT,
  })
  @Max(MAX_PAGE_LIMIT)
  @Min(1)
  @IsInt()
  @ToInteger()
  limit: number = DEFAULT_PAGE_LIMIT;

  @ApiPropertyOptional({ description: 'The nextCursor of the previous page.' })
  @IsOptional()
  @IsCursor()
  cursor?: string;
}

// Only called after validation, so a cursor here always holds an id.
export function toPageRequest(query: PageQuery): PageRequest {
  const afterId = query.cursor === undefined ? undefined : decodeCursor(query.cursor);

  return afterId === undefined ? { limit: query.limit } : { limit: query.limit, afterId };
}

export function toPageResponse<T>(page: Page<T>): PageResponse<T> {
  return {
    data: page.items,
    nextCursor: page.nextAfterId === null ? null : encodeCursor(page.nextAfterId),
  };
}
