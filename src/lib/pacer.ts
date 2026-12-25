/** Spaces out requests to one site: wait() returns once `gapMs` (plus up to `jitterMs`) has passed since the last request. */
export class Pacer {
  private last = 0;

  constructor(
    private readonly gapMs: number,
    private readonly jitterMs = Math.round(gapMs / 3),
  ) {}

  async wait(): Promise<void> {
    const due = this.last + this.gapMs + Math.random() * this.jitterMs;
    const ms = due - Date.now();
    if (this.last && ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    this.last = Date.now();
  }
}
