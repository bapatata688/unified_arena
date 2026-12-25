/**
 * In-memory sequential FIFO execution mutex for deterministic sandbox runs
 * and Windows NTFS file lock prevention.
 */
export class ExecutionMutex {
  constructor() {
    this.queue = Promise.resolve();
  }

  /**
   * Enqueues an execution task into a strict sequential FIFO Promise chain.
   * Guarantees that subsequent tasks wait for prior child processes to exit completely.
   */
  runExclusive(task) {
    const nextTask = this.queue.then(
      () => task(),
      () => task()
    );
    this.queue = nextTask.then(
      () => {},
      () => {}
    );
    return nextTask;
  }
}

export const sandboxMutex = new ExecutionMutex();
