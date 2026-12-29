/**
 * Changing images: rom.fullFrames.edit()/add()/move() and the same for
 * fonts and sprites. Every change is checked against the original ROM:
 * only the expected bytes may differ, all other images, glyphs and
 * strings must stay the same, and a saved ROM must load with the added
 * area known. Tests that need ROM files are skipped when they are missing.
 */
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { readTypeByte } from "../src/decoding/FrameStorage.js";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { loadRom, graphicRoms } from "./helpers/roms.js";

const hash = (image: DmdImage | null) =>
  image === null
    ? "-"
    : createHash("sha1")
        .update(`${image.width}x${image.height}`)
        .update(
          Buffer.concat(
            [...image.planes, image.mask ?? new Uint8Array(0)].map((p) => Buffer.from(p)),
          ),
        )
        .digest("hex")
        .slice(0, 12);

/** A fingerprint of every full frame image, glyph and string. */
function fingerprints(rom: Rom) {
  const frames = [...rom.fullFrames].map(hash);
  const glyphs = rom.fonts.map((font) => [...font].map(([, glyph]) => hash(glyph)));
  const strings = rom.strings.tables().map((t) => t.entries.map((e) => e.text).join("|"));
  return { frames, glyphs, strings };
}

/** The positions where two byte arrays differ. */
function differences(a: Uint8Array, b: Uint8Array): number[] {
  const found: number[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      found.push(i);
    }
  }
  return found;
}

/** A copy of a full frame image with the pixels of one written byte flipped. */
function changed(image: DmdImage, at: number): DmdImage {
  const data = image.planes[0].slice();
  data[at] ^= 0xff;
  return new DmdImage({
    width: 128,
    height: 32,
    planes: [data],
    mask: image.mask,
    encoding: 255,
    address: -1,
  });
}

/** The position of an added image, or undefined if the ROM has no room for it. */
function addIfRoom(rom: Rom, image: DmdImage): number | undefined {
  try {
    return rom.fullFrames.add(image);
  } catch (error) {
    expect(String(error)).toMatch(/no free space/);
    return undefined;
  }
}

/** The first written (not masked) byte of an image, and an image that can be encoded. */
function editable(rom: Rom) {
  for (let i = 0; i < rom.fullFrames.count; i++) {
    const image = rom.fullFrames.get(i);
    if (image === null || image.xorFlags?.some((f) => f !== 0)) {
      continue;
    }
    const at = image.mask?.findIndex((m) => m === 0) ?? 0;
    try {
      WPCEdit.encodeFullFrame(changed(image, at));
    } catch {
      continue;
    }
    return { index: i, image, at };
  }
  return null;
}

describe("full frame images", () => {
  test("a ROM without changes has no WPCEdit marker, and info() fits the images", () => {
    for (const name of graphicRoms.slice(0, 2)) {
      const rom = loadRom(name);
      const info = rom.fullFrames.info(0)!;
      expect(info.pointerAddress).toBe(rom.graphicsTable.address);
      expect(info.address).toBe(rom.fullFrames.get(0)!.address);
      expect(info.room).toBe(info.size);
      expect(rom.fullFrames.info(rom.fullFrames.count)).toBeNull();
      expect(rom.fullFrames.usages(0)).toContain(0);
    }
  });

  test.skipIf(graphicRoms.length === 0)("a smaller image keeps the room of the first one", () => {
    for (const encodings of [undefined, [0x01, 0x02]]) {
      const { fullFrames } = loadRom(graphicRoms[0]);
      const empty = DmdImage.fromPixels(128, 32, new Uint8Array(128 * 32));
      const index = Array.from({ length: fullFrames.count }, (_, i) => i).find(
        (i) => (fullFrames.info(i)?.size ?? 0) > 100,
      )!;
      const { room } = fullFrames.info(index)!;
      fullFrames.edit(index, empty, { encodings });
      expect(fullFrames.info(index)!.size).toBeLessThan(room);
      expect(fullFrames.info(index)!.room).toBe(room);
    }
  });

  describe.skipIf(graphicRoms.length === 0).each(graphicRoms)("%s", (name) => {
    test("edit() writes a changed image in place and changes nothing else", () => {
      const rom = loadRom(name);
      const original = rom.toBytes();
      const before = fingerprints(rom);
      const found = editable(rom);
      if (found === null) {
        expect(rom.fullFrames.count).toBe(0); // Gilligan's Island has no full frame images.
        return;
      }
      const { index, image, at } = found;
      const info = rom.fullFrames.info(index)!;
      const next = changed(image, at);
      let usages: number[];
      try {
        usages = rom.fullFrames.edit(index, next);
      } catch (e) {
        // It can be larger than the old one: then nothing may have changed.
        expect(String(e)).toMatch(/Use add\(\) and move\(\)/);
        expect(differences(original, rom.toBytes())).toEqual([]);
        return;
      }
      expect(usages).toEqual(rom.fullFrames.usages(index));
      for (const i of usages) {
        expect(rom.fullFrames.get(i)!.mask).toEqual(next.mask ?? new Uint8Array(512));
        expect(rom.fullFrames.get(i)!.planes[0]).toEqual(
          next.planes[0].map((b, j) => (next.mask?.[j] ? 0 : b)),
        );
      }
      // Only bytes of the image changed.
      for (const d of differences(original, rom.toBytes())) {
        expect(d).toBeGreaterThanOrEqual(info.address);
        expect(d).toBeLessThan(info.address + info.room);
      }
      const after = fingerprints(rom);
      expect(after.strings).toEqual(before.strings);
      expect(after.glyphs).toEqual(before.glyphs);
      after.frames.forEach((h, i) => {
        if (!usages.includes(i)) {
          expect(h, `image ${i}`).toBe(before.frames[i]);
        }
      });
      expect(rom.isModified).toBe(true);
      rom.revert();
      expect(differences(original, rom.toBytes())).toEqual([]);
    }, 30_000); // a whole ROM: slow on some computers

    test("edit() and add() only use the encodings of the ROM's own images, unless told otherwise", () => {
      const rom = loadRom(name);
      const own = new Set<number>();
      rom.context.frames.forEach(({ storage }, i) => {
        const encoding = rom.fullFrames.info(i)!.typeByte & 0x0f;
        // A few games have no code for the encoding of some of their own images.
        const { undrawable } = rom.context.drawingCode!;
        const isOrdinary = encoding !== 0x04 || !storage.isType4Mirrored;
        if (isOrdinary && !undrawable.includes(encoding)) {
          own.add(encoding);
        }
      });
      expect(rom.fullFrames.encodings).toEqual([...own].sort((a, b) => a - b));
      const found = editable(rom);
      if (found === null) {
        return;
      }
      const next = changed(found.image, found.at);
      const address = addIfRoom(rom, next);
      if (address === undefined) {
        return;
      }
      const [storage] = rom.context.drawingCode!.storages;
      const typeOf = (at: number) => readTypeByte(rom.toBytes(), at, storage) & 0x0f;
      expect(own.has(typeOf(address))).toBe(true);
      try {
        rom.fullFrames.edit(found.index, next);
        expect(own.has(rom.fullFrames.info(found.index)!.typeByte & 0x0f)).toBe(true);
      } catch (e) {
        expect(String(e)).toMatch(/Use add\(\) and move\(\)/);
      }
      // Asked for, another encoding is used: 0x00 can show any image without a mask
      if (!next.mask?.some((m) => m)) {
        try {
          const raw = rom.fullFrames.add(next, undefined, { encodings: [0x00] });
          expect(typeOf(raw)).toBe(0x00);
        } catch (e) {
          // 513 bytes is a lot, and without a type byte there is only one encoding.
          expect(String(e)).toMatch(storage.hasTypeByte ? /no free space/ : /None of the allowed/);
        }
      }
      // The encodings are those the ROM had when it was loaded
      expect(rom.fullFrames.encodings).toEqual([...own].sort((a, b) => a - b));
      rom.revert();
      expect(rom.fullFrames.encodings).toEqual([...own].sort((a, b) => a - b));
    }, 30_000);

    test("add() and move() put a new image in free space with a marker", () => {
      const rom = loadRom(name);
      const original = rom.toBytes();
      const before = fingerprints(rom);
      const found = editable(rom);
      if (found === null) {
        return;
      }
      const next = changed(found.image, found.at);
      const freeBefore = rom.space.summary().free;
      const address = addIfRoom(rom, next);
      if (address === undefined) {
        return;
      }
      const page = Math.floor(address / 0x4000);
      expect(rom.space.marker(page)).toBe(address - 8);
      // Nothing points to it yet.
      expect(fingerprints(rom)).toEqual(before);
      try {
        rom.fullFrames.move(found.index, address);
      } catch (e) {
        // In some ROMs a font table found by the library overlaps the
        // graphics table, so a pointer can't change without changing it.
        // Others have images with and without a type byte.
        expect(String(e)).toMatch(/other images or glyphs than before|with other code/);
        expect(rom.fullFrames.info(found.index)!.address).toBe(found.image.address);
        return;
      }
      expect(rom.fullFrames.info(found.index)!.address).toBe(address);
      expect(rom.fullFrames.get(found.index)!.planes[0]).toEqual(
        next.planes[0].map((b, j) => (next.mask?.[j] ? 0 : b)),
      );
      const after = fingerprints(rom);
      after.frames.forEach((h, i) => {
        if (i !== found.index) {
          expect(h, `image ${i}`).toBe(before.frames[i]);
        }
      });
      expect(after.glyphs).toEqual(before.glyphs);
      expect(after.strings).toEqual(before.strings);
      // Only the marker, the image (and its 0x00) and the 3-byte pointer changed.
      const { encodings } = rom.fullFrames;
      const typeByteLength = rom.context.drawingCode!.storages[0].hasTypeByte ? 1 : 0;
      const size = WPCEdit.encodeFullFrame(next, { encodings }).bytes.length - 1 + typeByteLength;
      const pointer = rom.fullFrames.info(found.index)!.pointerAddress;
      for (const d of differences(original, rom.toBytes())) {
        const inAdded = d >= address - 8 && d <= address + size;
        const inPointer = d >= pointer && d < pointer + 3;
        expect(inAdded || inPointer, `byte 0x${d.toString(16)}`).toBe(true);
      }
      // Saved and loaded again: the area is known as added, and as much is free.
      const freeAfter = rom.space.summary().free;
      expect(freeAfter).toBeLessThan(freeBefore);
      const saved = WPCEdit.load(rom.toBytes());
      expect(saved.space.marker(page)).toBe(address - 8);
      const added = saved.space.areas().find((a) => a.use === "added" && a.start === address - 8)!;
      expect(added.end).toBeGreaterThanOrEqual(address + size);
      expect(saved.space.summary().free).toBe(freeAfter);
      expect(saved.fullFrames.get(found.index)!.planes[0]).toEqual(
        rom.fullFrames.get(found.index)!.planes[0],
      );
      // The next add() comes right after, without a new marker.
      // (Unless the page is full.)
      if (saved.space.free(page).some((a) => a.end - a.start > size + 1)) {
        const second = saved.fullFrames.add(next, page);
        expect(second).toBeGreaterThanOrEqual(address + size);
        expect(second).toBeLessThanOrEqual(address + size + 1);
        expect(saved.space.marker(page)).toBe(address - 8);
      }
      // Back to the original.
      rom.revert();
      expect(differences(original, rom.toBytes())).toEqual([]);
    }, 30_000);

    test("edit(), add() and move() refuse what can't be done, and change nothing", () => {
      const rom = loadRom(name);
      const original = rom.toBytes();
      const found = editable(rom);
      if (found === null) {
        return;
      }
      // Noise doesn't fit where an image is (513 bytes raw at the smallest).
      let seed = 7;
      const noise = DmdImage.fromPixels(
        128,
        32,
        Array.from(
          { length: 4096 },
          () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1,
        ),
      );
      if (rom.fullFrames.info(found.index)!.room < 513) {
        expect(() => rom.fullFrames.edit(found.index, noise)).toThrow(/Use add\(\) and move\(\)/);
      }
      expect(() => rom.fullFrames.edit(rom.fullFrames.count, noise)).toThrow(/no full frame image/);
      expect(() => rom.fullFrames.move(found.index, found.image.address + 1)).toThrow(
        /not where a full frame image starts/,
      );
      expect(() =>
        rom.fullFrames.edit(found.index, DmdImage.fromPixels(8, 8, new Array(64).fill(0))),
      ).toThrow(/128 x 32/);
      expect(() => rom.fullFrames.add(noise, 9999)).toThrow(/no free space/);
      expect(differences(original, rom.toBytes())).toEqual([]);
      expect(rom.isModified).toBe(false);
    }, 30_000);
  });
});

/** The first glyph of a kind (a header test), with its table and index. */
function findGlyph(rom: Rom, test: (header: number | null, glyph: DmdImage) => boolean) {
  for (const font of rom.fonts) {
    for (const index of font.indices) {
      const glyph = font.glyph(index);
      const info = font.info(index);
      if (
        glyph !== null &&
        info !== null &&
        glyph.width >= 1 &&
        glyph.height >= 1 &&
        glyph.width <= 128 &&
        glyph.height <= 32 &&
        test(info.header, glyph)
      ) {
        return { font, index, glyph, info };
      }
    }
  }
  return null;
}

/** A glyph with the first pixel of each plane flipped. */
function flipped(glyph: DmdImage): DmdImage {
  const planes = glyph.planes.map((p) => {
    const copy = p.slice();
    copy[0] ^= 0x01;
    return copy;
  });
  return new DmdImage({
    width: glyph.width,
    height: glyph.height,
    planes,
    encoding: 255,
    address: -1,
  });
}

describe.skipIf(graphicRoms.length === 0).each(graphicRoms)("glyphs in %s", (name) => {
  test("edit() changes a glyph in place and every glyph that shares it, and nothing else", () => {
    const rom = loadRom(name);
    const original = rom.toBytes();
    const before = fingerprints(rom);
    const found = findGlyph(
      rom,
      (header, glyph) => (header === null || header === 0) && glyph.planes.length === 1,
    )!;
    expect(found).not.toBeNull();
    const next = flipped(found.glyph);
    let usages;
    try {
      usages = found.font.edit(found.index, next);
    } catch (e) {
      // A glyph that shares its last bytes with the next one can't always change.
      expect(String(e)).toMatch(/Use add\(\) and move\(\)/);
      expect(differences(original, rom.toBytes())).toEqual([]);
      return;
    }
    expect(usages).toContainEqual({ font: found.font.index, index: found.index });
    for (const u of usages) {
      expect(hash(rom.fonts[u.font].glyph(u.index))).toBe(hash(next));
    }
    for (const d of differences(original, rom.toBytes())) {
      expect(d).toBeGreaterThanOrEqual(found.info.address);
      expect(d).toBeLessThan(found.info.address + found.info.size);
    }
    const after = fingerprints(rom);
    expect(after.frames).toEqual(before.frames);
    expect(after.strings).toEqual(before.strings);
    after.glyphs.forEach((list, f) =>
      list.forEach((h, i) => {
        const index = rom.fonts[f].indices[i];
        if (!usages.some((u) => u.font === f && u.index === index)) {
          expect(h, `glyph ${index} in table ${f}`).toBe(before.glyphs[f][i]);
        }
      }),
    );
  });

  test("a wider glyph goes to free space with add() and move(), and a saved ROM knows it", () => {
    const rom = loadRom(name);
    const before = fingerprints(rom);
    const found = findGlyph(
      rom,
      (header, glyph) =>
        (header === null || header === 0) && glyph.planes.length === 1 && glyph.width < 120,
    )!;
    const pixels = Array.from(found.glyph.toPixels());
    const width = found.glyph.width + 8;
    const wider = DmdImage.fromPixels(
      width,
      found.glyph.height,
      Array.from({ length: width * found.glyph.height }, (_, i) => {
        const x = i % width;
        const y = Math.floor(i / width);
        return x < found.glyph.width ? pixels[y * found.glyph.width + x] : (x + y) % 2;
      }),
    );
    let address;
    try {
      address = found.font.add(wider);
    } catch (e) {
      expect(String(e)).toMatch(/no free space/);
      return; // Some ROMs have no free space in the page of the font.
    }
    expect(Math.floor(address / 0x4000)).toBe(Math.floor(found.info.address / 0x4000));
    rom.fonts[found.font.index].move(found.index, address);
    expect(hash(rom.fonts[found.font.index].glyph(found.index))).toBe(hash(wider));
    const after = fingerprints(rom);
    expect(after.frames).toEqual(before.frames);
    expect(after.strings).toEqual(before.strings);
    const saved = WPCEdit.load(rom.toBytes());
    expect(hash(saved.fonts[found.font.index].glyph(found.index))).toBe(hash(wider));
    expect(
      saved.space.areas().some((a) => a.use === "added" && a.start <= address && a.end > address),
    ).toBe(true);
  });

  test("a bi-color sprite can be written, and glyphs refuse masks and sizes the ROM can't hold", () => {
    const rom = loadRom(name);
    const original = rom.toBytes();
    const found = findGlyph(rom, () => true)!;
    const masked = DmdImage.fromPixels(8, 1, new Array(8).fill(1), { mask: new Array(8).fill(1) });
    expect(() => found.font.edit(found.index, masked)).toThrow(/no mask/);
    const tall = DmdImage.fromPixels(8, 33, new Array(8 * 33).fill(1));
    expect(() => found.font.edit(found.index, tall)).toThrow(/1-128 pixels wide and 1-32 high/);
    const glyph = DmdImage.fromPixels(16, 4, new Array(64).fill(1));
    const [plane] = glyph.planes;
    const threePlanes = new DmdImage({ ...glyph, planes: [plane, plane, plane] });
    expect(() => found.font.edit(found.index, threePlanes)).toThrow(/at most two planes/);
    const shortPlane = new DmdImage({ ...glyph, planes: [plane.subarray(1)] });
    expect(() => found.font.edit(found.index, shortPlane)).toThrow(/Plane 0 has/);
    expect(() => found.font.edit(256, glyph)).toThrow(/no glyph 256/);
    expect(() => found.font.move(found.index, found.info.address + 1)).toThrow(
      /not where a glyph starts/,
    );
    expect(differences(original, rom.toBytes())).toEqual([]);
    const sprite = findGlyph(rom, (header, glyph) => glyph.planes.length === 2);
    if (sprite !== null) {
      const next = flipped(sprite.glyph);
      try {
        sprite.font.edit(sprite.index, next);
      } catch (e) {
        expect(String(e)).toMatch(/Use add\(\) and move\(\)/);
        let address;
        try {
          address = sprite.font.add(next);
        } catch (e2) {
          expect(String(e2)).toMatch(/no free space/);
          return;
        }
        rom.fonts[sprite.font.index].move(sprite.index, address);
      }
      expect(hash(rom.fonts[sprite.font.index].glyph(sprite.index))).toBe(hash(next));
    }
  });
});
