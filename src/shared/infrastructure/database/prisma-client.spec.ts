import { DATABASE_LIMITS, sessionOptions } from './prisma-client';

// Some proxies in front of PostgreSQL, such as the one of Neon, pass on the startup
// parameter options and drop the other ones. Every setting of the session goes there.
describe('sessionOptions', () => {
  it('asks for UTC and every limit of the API in the one startup parameter options', () => {
    expect(sessionOptions(DATABASE_LIMITS)).toBe(
      '-c TimeZone=UTC -c lock_timeout=3000 -c statement_timeout=5000 ' +
        '-c idle_in_transaction_session_timeout=15000',
    );
  });

  it('asks for the limits it is given', () => {
    expect(
      sessionOptions({
        ...DATABASE_LIMITS,
        lockMs: 200,
        statementMs: 300,
        idleInTransactionMs: 400,
      }),
    ).toBe(
      '-c TimeZone=UTC -c lock_timeout=200 -c statement_timeout=300 ' +
        '-c idle_in_transaction_session_timeout=400',
    );
  });
});
