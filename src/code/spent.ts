/** The request of our own for what was used, beside those of the protocol. */
export const usageMethod = '_netro/usage';

/** What one request to an AI model used. */
export interface Spent {
  at: string;
  /** Such as "anthropic/claude-sonnet-5-6". */
  model: string;
  chatId: string;
  chat: string;
  input: number;
  output: number;
  /** In dollars, as an estimate. Null if the price is not known. */
  cost: number | null;
}
