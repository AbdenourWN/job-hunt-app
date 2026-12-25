/**
 * Thrown when a run can't go on yet: your Claude usage limit or the daily cap is reached.
 * The worker puts the run back in the queue until `until` instead of failing it.
 */
export class MustWait extends Error {
  constructor(
    message: string,
    readonly until: Date,
  ) {
    super(message);
    this.name = "MustWait";
  }
}
