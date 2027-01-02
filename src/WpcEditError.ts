/**
 * Why the library couldn't do something:
 *
 * - `not-a-wpc-rom`: the file isn't a WPC ROM, or its images can't be found.
 * - `not-found`: there is no such string, image, glyph, table or score.
 * - `invalid-text`: the text can't be a string, a name or initials in the ROM.
 * - `invalid-score`: the game can't have the score or high score.
 * - `invalid-track`: the game can't have a sound track with the number.
 * - `invalid-version`: the game can't show the version.
 * - `invalid-adjustment`: the menu of the game can't show the new adjustment.
 * - `too-many-adjustments`: the game has no room in its memory for more adjustments.
 * - `invalid-image`: the ROM can't hold the image.
 * - `invalid-bmp`: the file isn't a BMP that can be read.
 * - `invalid-index`: a new glyph can't have the number, for example since there is one already.
 * - `too-many-glyphs`: the font would have more glyphs than the game can use.
 * - `invalid-address`: the address isn't in the ROM, or nothing can be moved to it.
 * - `invalid-size`: the ROM can't be expanded to the size.
 * - `unknown-header`: the glyph is stored in a way the library doesn't know.
 * - `does-not-fit`: the new data is larger than the old. Use `add()` and `move()`.
 * - `no-free-space`: there is no room in the free space.
 * - `would-overwrite`: the change would write over something else. Use `add()` and `move()`.
 * - `would-lose-data`: after the change the library wouldn't find the same things in the ROM.
 * - `unexpected-bytes`: the ROM doesn't have the bytes that `patch()` was to replace.
 * - `holds-marker`: the data looks like the marker that `add()` writes.
 */
export type WpcEditErrorCode =
  | "not-a-wpc-rom"
  | "not-found"
  | "invalid-text"
  | "invalid-score"
  | "invalid-track"
  | "invalid-version"
  | "invalid-adjustment"
  | "too-many-adjustments"
  | "invalid-image"
  | "invalid-bmp"
  | "invalid-index"
  | "too-many-glyphs"
  | "invalid-address"
  | "invalid-size"
  | "unknown-header"
  | "does-not-fit"
  | "no-free-space"
  | "would-overwrite"
  | "would-lose-data"
  | "unexpected-bytes"
  | "holds-marker";

/** An error that the library throws on purpose. When it does, nothing in the ROM has changed. */
export class WpcEditError extends Error {
  public override readonly name = "WpcEditError";

  constructor(
    /** Tells the errors apart. The message can change between versions, but not the code. */
    public readonly code: WpcEditErrorCode,
    message: string,
  ) {
    super(message);
  }
}
