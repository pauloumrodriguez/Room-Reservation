// A bug, not a request to answer: the application layer must turn another company's
// id into a 404 before it asks for a unit of work in that company.
export class CompanyOutOfReachError extends Error {
  constructor() {
    super('Only the BUILDING_ADMIN may run work inside a company other than their own.');
    this.name = new.target.name;
  }
}
