/**
 * Thrown when a run's feature lacks some setup, such as a draft without the PDF tools. The worker ends the run with
 * the reason and points you to the setup step, once a day.
 */
export class Closed extends Error {
  constructor(
    message: string,
    /** The setup step to finish. */
    readonly step: string,
  ) {
    super(message);
    this.name = "Closed";
  }
}
