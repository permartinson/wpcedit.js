/**
 * New glyphs in the fonts: where there is room for them, and what is
 * refused. Tests that need ROM files are skipped when they are missing.
 */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { DmdImage, Font, NewGlyph, Rom } from "../src/WPCEdit.js";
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

/** The planes of every glyph the ROM had from the start, and of every full frame image, and the texts. */
function contentsOf(rom: Rom) {
  const planes = (image: DmdImage | null) => image?.planes.map((plane) => plane.join()).join("|");
  return {
    glyphs: rom.fonts.map((font) => new Map([...font].map(([i, glyph]) => [i, planes(glyph)]))),
    frames: [...rom.fullFrames].map(planes),
    texts: rom.strings.tables().map((table) => table.entries.map(({ text }) => text)),
  };
}

/** Adds 3 glyphs to each text font that has room. Gives what was added, by font index. */
function addToAll(rom: Rom) {
  const added = new Map<number, readonly NewGlyph[]>();
  for (const { index } of rom.fonts.filter(isTextFont)) {
    const font = rom.fonts[index];
    const glyphs = newGlyphs(font, 3);
    if (!added.has(index) && codeOf(() => font.planGlyphs(glyphs)) === "no error") {
      font.addGlyphs(glyphs).fonts.forEach((other) => added.set(other, glyphs));
    }
  }
  return added;
}

describe.each(graphicRoms)("addGlyphs() in %s", (name) => {
  test("adds glyphs to all fonts with room, and nothing else changes", () => {
    const rom = loadRom(name);
    const before = contentsOf(rom);
    const original = rom.toBytes();
    const isFree = new Uint8Array(original.length);
    rom.space.free().forEach(({ start, end }) => isFree.fill(1, start, end));
    const added = addToAll(rom);
    for (const font of added.keys()) {
      isFree.fill(1, rom.fonts[font].pointerAddress, rom.fonts[font].pointerAddress + 3);
    }
    const expected = before.glyphs.map((glyphs, font) => {
      const extra = added.get(font) ?? [];
      return new Map([
        ...glyphs,
        ...extra.map(({ index, image }) => [index, image.planes[0].join()] as const),
      ]);
    });

    rom.checksum.update();
    const saved = rom.toBytes();
    const changed = [...saved.keys()].filter((i) => saved[i] !== original[i] && !isFree[i]);
    // The checksum: its 2 bytes and the 2 that make it right.
    expect(changed.length).toBeLessThanOrEqual(4);
    for (const now of [rom, WPCEdit.load(saved)]) {
      expect(contentsOf(now)).toEqual({ ...before, glyphs: expected });
    }

    rom.revert();
    expect(Buffer.from(rom.toBytes()).equals(original)).toBe(true);
    expect(contentsOf(rom)).toEqual(before);
  });
});

describe.skipIf(!hasRom(JUNK_YARD))("after addGlyphs()", () => {
  const setUp = () => {
    const rom = loadRom(JUNK_YARD);
    const { index } = rom.fonts.find(isTextFont) as Font;
    const [glyph] = newGlyphs(rom.fonts[index], 1);
    const plan = rom.fonts[index].planGlyphs([glyph]);
    expect(rom.fonts[index].addGlyphs([glyph])).toEqual(plan);
    return { rom, font: () => rom.fonts[index], number: glyph.index };
  };

  test("the new glyph can be changed in place, and replaced with add() and move()", () => {
    const { font, number } = setUp();
    const height = font().glyph(number)?.height ?? 0;
    font().edit(number, makeGlyph(4, height));
    expect(font().glyph(number)?.width).toBe(4);
    // It has the room it had from the start.
    font().edit(number, makeGlyph(5, height));
    font().move(number, font().add(makeGlyph(12, height)));
    expect(font().glyph(number)?.width).toBe(12);
  });

  test("more glyphs can be added, also when the saved ROM is loaded again", () => {
    const { rom, font, number } = setUp();
    const again = WPCEdit.load(rom.toBytes()).fonts[font().index];
    again.addGlyphs(newGlyphs(again, 2));
    font().addGlyphs(newGlyphs(font(), 2));
    expect(font().indices).toEqual(expect.arrayContaining([number, number + 1, number + 2]));
  });

  test("a text can have the new number", () => {
    const { rom, number } = setUp();
    const find = (from: Rom, text: string) =>
      from.strings.tables().flatMap(({ entries }) => entries.filter((e) => e.text === text));
    const [entry] = find(rom, "INSERT COINS");
    const text = `INSERT C\\x${number.toString(16).toUpperCase()}INS`;
    rom.strings.edit(entry, text);
    expect(find(WPCEdit.load(rom.toBytes()), text)).not.toHaveLength(0);
  });

  test("nothing is changed if one of the glyphs is refused", () => {
    const { rom, font } = setUp();
    const before = rom.toBytes();
    const glyphs = [...newGlyphs(font(), 1), { index: 65, image: makeGlyph(5, 7) }];
    expect(codeOf(() => font().addGlyphs(glyphs))).toBe("invalid-index");
    expect(Buffer.from(rom.toBytes()).equals(before)).toBe(true);
  });
});
