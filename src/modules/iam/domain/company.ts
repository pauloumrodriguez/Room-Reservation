export interface CreateCompanyInput {
  id: string;
  name: string;
  now: Date;
}

export interface CompanyState {
  id: string;
  name: string;
  isActive: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// A tenant of the building. Deleting a company only deactivates it: its bookings
// and users stay in the history.
export class Company {
  private constructor(private readonly props: CompanyState) {}

  static create(input: CreateCompanyInput): Company {
    return new Company({
      id: input.id,
      name: input.name.trim(),
      isActive: true,
      deactivatedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(state: CompanyState): Company {
    return new Company({ ...state });
  }

  toState(): CompanyState {
    return { ...this.props };
  }

  // Returns false when there was nothing to do, so a repeated DELETE changes nothing.
  deactivate(now: Date): boolean {
    if (!this.props.isActive) {
      return false;
    }

    this.props.isActive = false;
    this.props.deactivatedAt = now;
    this.props.updatedAt = now;

    return true;
  }

  get id(): string {
    return this.props.id;
  }

  get isActive(): boolean {
    return this.props.isActive;
  }
}
