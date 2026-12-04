// Response headers that several routes document the same way.

export const LOCATION_HEADER = {
  Location: {
    description: 'The path of the resource just created.',
    schema: { type: 'string' },
  },
};

export const ETAG_HEADER = {
  ETag: {
    description: 'The version of the booking, as a strong tag. Send it back in If-Match.',
    schema: { type: 'string', example: '"3"' },
  },
};
