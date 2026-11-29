import { DomainError } from './domain-error';

export class RuleViolationsError extends DomainError {
  readonly code = 'RULE_VIOLATIONS';

  constructor(readonly violations: readonly DomainError[]) {
    super(`${String(violations.length)} business rule violation(s)`);
  }
}
