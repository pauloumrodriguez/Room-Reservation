export interface RefreshSessionData {
  refreshToken: string;
}

export class RefreshSessionCommand {
  constructor(readonly data: RefreshSessionData) {}
}
