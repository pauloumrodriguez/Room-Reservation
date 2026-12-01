export interface GetCurrentUserData {
  userId: string;
}

export class GetCurrentUserQuery {
  constructor(readonly data: GetCurrentUserData) {}
}
