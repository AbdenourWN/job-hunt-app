/** Something a setup step needs before it can be saved: which question, and what to do, in words. */
export interface Problem {
  /** The id of the field on the page, so the message can lead to it. Empty when it's about the whole step. */
  field: string;
  text: string;
}
