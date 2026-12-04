import { IfMatchRequiredError } from './if-match-required.error';

const STRONG_VERSION_TAG = /^"([1-9]\d{0,8})"$/;

// The ETag of a versioned resource is its version, as a strong tag: "3".
export function entityTagOf(version: number): string {
  return `"${String(version)}"`;
}

// The version the client says it last read, from If-Match. Without the header the
// change is refused (428). Anything other than one strong tag ("3"), such as W/"3", *
// or a list, cannot match the current version: it reads as version 0, which no
// resource has, so the domain refuses it like any stale version (412).
export function expectedVersionFrom(ifMatch: string | undefined): number {
  if (ifMatch === undefined) {
    throw new IfMatchRequiredError();
  }

  const match = STRONG_VERSION_TAG.exec(ifMatch);

  return match === null ? 0 : Number(match[1]);
}
