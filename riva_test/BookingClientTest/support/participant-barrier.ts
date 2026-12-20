// Reusable exact-count gate that releases prepared concurrent participants together while retaining their original indices.
export class ParticipantBarrier {
  private readonly arrivedIndices = new Set<number>();
  private readonly gate: Promise<void>;
  private releaseGate!: () => void;
  private released = false;

  /**
   * Initializes a closed gate for an exact participant population.
   * Inputs: positive participant count. Output: barrier that opens only after every unique index arrives.
   */
  constructor(private readonly participantCount: number) {
    if (!Number.isInteger(participantCount) || participantCount <= 0) {
      throw new Error('ParticipantBarrier requires a positive integer participant count.');
    }
    this.gate = new Promise<void>((resolve) => {
      this.releaseGate = resolve;
    });
  }

  /**
   * Registers one prepared participant, awaits the shared gate, then runs its indexed operation.
   * Inputs: zero-based unique participant index and deferred operation. Output: that operation's original result or rejection.
   */
  async run<T>(index: number, operation: () => Promise<T>): Promise<T> {
    if (!Number.isInteger(index) || index < 0 || index >= this.participantCount) {
      throw new Error(`Participant index ${index} is outside 0..${this.participantCount - 1}.`);
    }
    if (this.arrivedIndices.has(index)) {
      throw new Error(`Participant index ${index} arrived at the barrier more than once.`);
    }
    this.arrivedIndices.add(index);
    if (this.arrivedIndices.size === this.participantCount && !this.released) {
      this.released = true;
      this.releaseGate();
    }
    await this.gate;
    return operation();
  }
}
