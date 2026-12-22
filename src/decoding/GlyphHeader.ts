/** The first byte of a glyph that has a header. Other glyphs start with their width (1-128). */
export const GlyphHeader = {
  monochrome: 0x00,
  /** Found in Indiana Jones, and read the same way as 0x00. */
  fd: 0xfd,
  /** Two planes: a pointer to plane 1, then plane 0. */
  bicolorIndirect: 0xfe,
  /** Two planes: plane 1, then plane 0. */
  bicolorDirect: 0xff,
} as const;
