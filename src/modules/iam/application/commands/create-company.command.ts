export interface CreateCompanyData {
  name: string;
}

export class CreateCompanyCommand {
  constructor(readonly data: CreateCompanyData) {}
}
