// A bug, not a request to answer: a transaction of its own was asked for while another
// one was in progress. It would take a second connection, see nothing the first one
// wrote and commit on its own, so the two would no longer succeed or fail together.
export class NestedTransactionError extends Error {
  constructor() {
    super('A transaction of its own cannot start inside the transaction in progress.');
    this.name = new.target.name;
  }
}
