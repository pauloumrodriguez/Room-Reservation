import helmet, { contentSecurityPolicy } from 'helmet';

const NOTHING = ["'none'"];
const OWN_FILES = ["'self'"];

// A response of the API is data, never a page: a browser that is made to open one may
// load nothing from it, frame it nowhere and send no form to it.
const API_POLICY = {
  defaultSrc: NOTHING,
  baseUri: NOTHING,
  formAction: NOTHING,
  frameAncestors: NOTHING,
};

// Swagger UI is a page, so it gets what it needs and no more: the scripts, styles and
// images the API serves with it, the two style blocks written in the page itself, the
// icons its style sheet carries as data, and calls to the API it documents.
const DOCUMENTATION_POLICY = {
  defaultSrc: NOTHING,
  scriptSrc: OWN_FILES,
  styleSrc: [...OWN_FILES, "'unsafe-inline'"],
  imgSrc: [...OWN_FILES, 'data:'],
  connectSrc: OWN_FILES,
  baseUri: NOTHING,
  formAction: NOTHING,
  frameAncestors: NOTHING,
};

// The headers of helmet in every response, with its defaults but two: the policy above
// in place of one made for sites, and no framing at all. Among them, browsers are told
// to come back over HTTPS only (HSTS) and not to guess content types (nosniff), and
// X-Powered-By is gone.
export const securityHeaders = helmet({
  contentSecurityPolicy: { useDefaults: false, directives: API_POLICY },
  xFrameOptions: { action: 'deny' },
});

// For the paths of the documentation, in place of the policy of the API.
export const documentationPolicy = contentSecurityPolicy({
  useDefaults: false,
  directives: DOCUMENTATION_POLICY,
});
