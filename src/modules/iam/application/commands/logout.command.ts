export interface LogoutData {
  userId: string;
  refreshToken: string;
}

export class LogoutCommand {
  constructor(readonly data: LogoutData) {}
}
