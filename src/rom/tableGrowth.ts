/** What may get more entries in a change. Everything else must have as many as before. */
export interface TableGrowth {
  /** The numbers of the font tables that get new glyphs. */
  readonly fonts?: readonly number[];
  /** How many strings each string table gets, at the end, by the key of the table. */
  readonly strings?: ReadonlyMap<string, number>;
  /** The string that gets another text in some tables, by the key of the table. */
  readonly renamed?: ReadonlyMap<string, { readonly index: number; readonly text: string }>;
}
