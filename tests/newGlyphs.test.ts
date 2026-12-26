/**
 * New glyphs in the fonts: where there is room for them, and what is
 * refused. Tests that need ROM files are skipped when they are missing.
 */
import { describe, expect, test } from "vitest";
import type { Font } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { isTextFont, makeGlyph, newGlyphs } from "./helpers/newGlyphs.js";
import { graphicRoms, hasRom, loadRom } from "./helpers/roms.js";

const JUNK_YARD = "jy_g11.1_2.rom";
const MEDIEVAL_MADNESS = "mm_g11.1_0.rom";

const planCode = (font: Font, indices: number[]) =>
  codeOf(() => font.planGlyphs(indices.map((index) => ({ index, image: makeGlyph(5, 7) }))));

describe.each(graphicRoms)("planGlyphs() in %s", (name) => {
  test("finds room in the page of the font, or in another page, without changing anything", () => {
    const rom = loadRom(name);
    const before = rom.toBytes();
    for (const font of rom.fonts.filter(isTextFont)) {
      try {
        const plan = font.planGlyphs(newGlyphs(font, 3));
        const ownPage = Math.floor(font.address / 0x4000);
        expect(plan.isMoved).toBe(plan.page !== ownPage);
        expect(plan.fonts).toContain(font.index);
        const room = rom.space.free(plan.page).map(({ start, end }) => end - start);
        expect(Math.max(...room)).toBeGreaterThanOrEqual(plan.byteLength);
      } catch (error) {
        const possible = ["no-free-space", "too-many-glyphs", "invalid-address"];
        expect(possible).toContain((error as { code?: string }).code);
      }
    }
    expect(rom.isModified).toBe(false);
    expect(Buffer.from(rom.toBytes()).equals(before)).toBe(true);
  });
});

describe.skipIf(!hasRom(JUNK_YARD))("planGlyphs() refuses", () => {
  const rom = hasRom(JUNK_YARD) ? loadRom(JUNK_YARD) : undefined;
  const textFont = () => rom?.fonts.find(isTextFont) as Font;

  test("a number the font has, also twice in the same call", () => {
    expect(planCode(textFont(), [65])).toBe("invalid-index");
    expect(planCode(textFont(), [0xc5, 0xc5])).toBe("invalid-index");
  });

  test("a number that isn't one byte, or none at all", () => {
    for (const index of [-1, 0, 256, 197.5, NaN]) {
      expect(planCode(textFont(), [index])).toBe("invalid-index");
    }
    expect(planCode(textFont(), [])).toBe("invalid-index");
  });

  test("a number before the first glyph, which the game shows for all that are missing", () => {
    const font = rom?.fonts.find(({ indices }) => indices[0] > 1) as Font;
    expect(planCode(font, [font.indices[0] - 1])).toBe("invalid-index");
  });

  test("more than 128 glyphs", () => {
    const font = textFont();
    const room = 128 - font.indices.length;
    const code = (count: number) => codeOf(() => font.planGlyphs(newGlyphs(font, count)));
    expect(code(room)).toBe("no error");
    expect(code(room + 1)).toBe("too-many-glyphs");
  });

  test("an image that can't be a glyph", () => {
    const image = makeGlyph(5, 33);
    expect(codeOf(() => textFont().planGlyphs([{ index: 0xc5, image }]))).toBe("invalid-image");
  });
});

test.skipIf(!hasRom(MEDIEVAL_MADNESS))("a font that no page has room for is refused", () => {
  const { fonts } = loadRom(MEDIEVAL_MADNESS);
  const codes = fonts
    .filter(isTextFont)
    .map((font) => codeOf(() => font.planGlyphs(newGlyphs(font, 3))));
  expect(codes).toContain("no-free-space");
});
