/** What may get more entries in a change. Everything else must have as many as before. */
export interface TableGrowth {
  /** The numbers of the font tables that get new glyphs. */
  readonly fonts?: readonly number[];
  /** How many strings each string table gets, at the end, by the key of the table. */
  readonly strings?: Map<string, number>;
}
