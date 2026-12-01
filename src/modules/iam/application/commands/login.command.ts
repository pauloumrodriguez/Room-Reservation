export interface LoginData {
  email: string;
  password: string;
  ip: string;
}

export class LoginCommand {
  constructor(readonly data: LoginData) {}
}
