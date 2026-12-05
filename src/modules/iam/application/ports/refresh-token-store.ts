export interface RefreshTokenRecord {
  id: string;
  userId: string;
  // Every token rotated from the same login shares the family, so reuse of an old
  // token can revoke the whole session at once.
  familyId: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

// The token itself only passes through on the way in: the store keeps a hash of it.
export interface NewRefreshToken {
  id: string;
  userId: string;
  familyId: string;
  token: string;
  expiresAt: Date;
}

export interface RefreshTokenStore {
  save(token: NewRefreshToken): Promise<void>;
  findByToken(token: string): Promise<RefreshTokenRecord | undefined>;
  // Marks the current token as used and saves the next one, all or nothing. Returns
  // false, saving nothing, when the current token was already used or revoked, as
  // when two requests race with the same token.
  rotate(currentId: string, next: NewRefreshToken, now: Date): Promise<boolean>;
  // Revokes every open token of the family, the one a rotation in progress adds
  // included: rotations and revocations of the same family never overlap.
  revokeFamily(familyId: string, now: Date): Promise<void>;
  // Ends every session of the users, as when they or their company are deactivated.
  revokeAllOfUsers(userIds: readonly string[], now: Date): Promise<void>;
}
