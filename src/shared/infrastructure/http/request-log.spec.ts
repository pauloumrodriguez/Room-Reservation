import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

import type { AuthenticatedRequest } from './authenticated-user';
import { pathOf, requestLogFields, traceIdOf } from './request-log';

type ExpressRequest = AuthenticatedRequest & { ip?: string; originalUrl?: string };

const requestTo = (url: string, extras: Partial<ExpressRequest> = {}): ExpressRequest => {
  const request = new IncomingMessage(new Socket());

  return Object.assign(request, { method: 'GET', url }, extras);
};

const responseTo = (request: IncomingMessage, traceId?: string | string[]): ServerResponse => {
  const response = new ServerResponse(request);

  if (traceId !== undefined) {
    response.setHeader('X-Request-Id', traceId);
  }

  return response;
};

describe('requestLogFields', () => {
  it('says who asked for what, as Express and the access token tell it', () => {
    const request = requestTo('/rooms?name=ipe', {
      originalUrl: '/api/v1/rooms?name=ipe',
      ip: '203.0.113.7',
      caller: { id: 'user-ana', companyId: 'company-acme', role: 'EMPLOYEE' },
    });

    expect(requestLogFields(request, responseTo(request, 'trace-1'))).toEqual({
      traceId: 'trace-1',
      method: 'GET',
      path: '/api/v1/rooms',
      ip: '203.0.113.7',
      userId: 'user-ana',
      companyId: 'company-acme',
    });
  });

  it('names nobody when no access token proved a caller', () => {
    const request = requestTo('/health', { originalUrl: '/health', ip: '203.0.113.7' });

    expect(requestLogFields(request, responseTo(request, 'trace-1'))).toMatchObject({
      userId: null,
      companyId: null,
    });
  });

  it('never carries the headers or the query string of the request', () => {
    const request = requestTo('/api/v1/me?token=rt_secret', { ip: '203.0.113.7' });
    request.headers.authorization = 'Bearer access-secret';
    request.headers.cookie = 'session=cookie-secret';

    const written = JSON.stringify(requestLogFields(request, responseTo(request, 'trace-1')));

    expect(written).not.toContain('secret');
  });

  it('still answers for a request that did not come through Express', () => {
    const request = new IncomingMessage(new Socket());

    expect(requestLogFields(request, responseTo(request))).toEqual({
      traceId: '',
      method: '',
      path: '',
      ip: null,
      userId: null,
      companyId: null,
    });
  });
});

describe('pathOf', () => {
  it('prefers the path as it was asked for to the one a mounted middleware sees', () => {
    expect(pathOf(requestTo('/rooms', { originalUrl: '/api/v1/rooms' }))).toBe('/api/v1/rooms');
    expect(pathOf(requestTo('/api/v1/rooms'))).toBe('/api/v1/rooms');
  });

  it.each([
    ['/api/v1/bookings?from=2030-06-01&email=ana@example.com', '/api/v1/bookings'],
    ['/api/v1/bookings?', '/api/v1/bookings'],
    ['?only=query', ''],
  ])('drops the query string of %s', (url, path) => {
    expect(pathOf(requestTo(url))).toBe(path);
  });
});

describe('traceIdOf', () => {
  it('reads the X-Request-Id the response carries', () => {
    expect(traceIdOf(responseTo(requestTo('/health'), 'trace-1'))).toBe('trace-1');
  });

  it.each([
    ['a response without one', undefined],
    ['a header written more than once', ['trace-1', 'trace-2']],
  ])('answers an empty id for %s', (_case, header) => {
    expect(traceIdOf(responseTo(requestTo('/health'), header))).toBe('');
  });
});
