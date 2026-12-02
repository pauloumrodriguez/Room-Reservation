// Cursor pagination in the terms of the application: items come in id order (UUID v7,
// so creation order) and a page starts after the last id of the previous one. The
// HTTP layer turns afterId into the opaque cursor of the contract.
export interface PageRequest {
  limit: number;
  afterId?: string;
}

export interface Page<T> {
  items: T[];
  // The id to continue after, or null on the last page.
  nextAfterId: string | null;
}
