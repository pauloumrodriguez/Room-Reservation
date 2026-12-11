const DEFAULT_PORT = 3000;
const MIN_JWT_SECRET_LENGTH = 32;
const WHOLE_NUMBER = /^\d+$/;
// http or https, a host name or an address, and maybe a port.
const ORIGIN = /^https?:\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(:\d+)?$/;

export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  // How many proxies stand between the internet and the API. The address of a caller
  // is read that many entries from the end of X-Forwarded-For; with 0, the header is
  // ignored and the address is the one of the connection.
  trustProxyHops: number;
  // The origins, other than the one of the API, whose pages a browser lets call it.
  // With none, a page of any other site is refused by the browser itself.
  corsAllowedOrigins: readonly string[];
}

// Reads and checks the environment once, at startup: a missing or weak value stops
// the API before it serves anything, instead of failing on the first request.
export function loadAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  const missing = ['DATABASE_URL', 'JWT_SECRET'].filter((name) => !env[name]);

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}.`);
  }

  const databaseUrl = env.DATABASE_URL ?? '';
  const jwtSecret = env.JWT_SECRET ?? '';
  const port = env.PORT === undefined ? DEFAULT_PORT : Number(env.PORT);
  const trustProxyHops = env.TRUST_PROXY_HOPS ?? '0';

  if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must have at least ${String(MIN_JWT_SECRET_LENGTH)} characters.`);
  }

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be a number between 1 and 65535.');
  }

  // A wrong number here is not a detail: one too many and any caller picks the address
  // the limits count them by; one too few and every caller shares the address of the proxy.
  if (!WHOLE_NUMBER.test(trustProxyHops)) {
    throw new Error('TRUST_PROXY_HOPS must be a whole number, zero or more.');
  }

  return {
    port,
    databaseUrl,
    jwtSecret,
    trustProxyHops: Number(trustProxyHops),
    corsAllowedOrigins: originsIn(env.CORS_ALLOWED_ORIGINS ?? ''),
  };
}

// Each entry must be exactly what a browser sends in Origin: scheme, host and port,
// in lower case and with nothing after. Anything else would never match a request,
// and a pattern such as * would open the API to pages nobody chose.
function originsIn(list: string): string[] {
  const origins = list.trim() === '' ? [] : list.split(',').map((origin) => origin.trim());

  if (!origins.every(isOrigin)) {
    throw new Error(
      'CORS_ALLOWED_ORIGINS must be a list of origins such as https://app.example.com, separated by commas.',
    );
  }

  return [...new Set(origins)];
}

function isOrigin(value: string): boolean {
  return ORIGIN.test(value) && URL.parse(value)?.origin === value;
}
