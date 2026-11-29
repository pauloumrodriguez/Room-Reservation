export class MissingTenantContextError extends Error {
  constructor() {
    super('No tenant in the current context. Database access must run inside TenantContext.run().');
    this.name = new.target.name;
  }
}
