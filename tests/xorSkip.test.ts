/**
 * XOR images that only skip (phase 7). In encoding 0x06/0x07 an XOR value
 * of 0 leaves the display as it is, which is what a mask does. Such
 * images show exactly the same as the same image with a mask, and
 * edit() writes them with a mask. Images that flip pixels with XOR can't
 * be written. Tests that need ROM files are skipped when they are missing.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

function load(name: string): Rom | null {
  try {
    return WPCEdit.load(new Uint8Array(readFileSync(join(romDir, name))));
  } catch {
    return null; // Funhouse and other ROMs without DMD graphics can't be loaded.
  }
}

/** A display with random pixels, the same every run. */
function randomDisplay(seed: number): DmdImage {
  let state = seed;
  const plane = Uint8Array.from({ length: 512 }, () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >> 8) & 0xff;
  });
  return new DmdImage({ width: 128, height: 32, planes: [plane], encoding: 255, address: -1 });
}

const hasXor = (image: DmdImage) => image.xorFlags !== null && image.xorFlags.some((b) => b != 0);
const flips = (image: DmdImage) => image.xorFlags!.some((flags, b) => (flags & image.xor![b]) != 0);

// Without ROM files (as on GitHub) the file has one skipped test, since
// Vitest fails a file that has none.
if (romFiles.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(romFiles)("XOR images in %s", (name) => {
  test("XOR that only skips shows the same as a mask, and edit() keeps how the image looks", () => {
    const rom = load(name);
    if (rom === null) {
      return;
    }
    const skipping: number[] = [];
    for (let i = 0; i < rom.fullFrames.count; i++) {
      const image = rom.fullFrames.get(i);
      if (image === null || !hasXor(image) || flips(image)) {
        continue;
      }
      skipping.push(i);
      const mask = Uint8Array.from(image.xorFlags!, (flag, b) =>
        flag != 0 || (image.mask?.[b] ?? 0) != 0 ? 0xff : 0x00,
      );
      const masked = new DmdImage({
        width: 128,
        height: 32,
        planes: [image.planes[0]],
        mask,
        encoding: 255,
        address: -1,
      });
      for (const seed of [1, 2]) {
        const display = randomDisplay(seed + i);
        expect(WPCEdit.mergePlanes(display, image).planes[0], `image ${i}`).toEqual(
          WPCEdit.mergePlanes(display, masked).planes[0],
        );
      }
    }
    if (skipping.length == 0) {
      return;
    }
    // The first and the last: written again where they are, they look the same.
    for (const index of [skipping[0], skipping[skipping.length - 1]]) {
      const image = rom.fullFrames.get(index)!;
      const display = randomDisplay(index);
      const before = WPCEdit.mergePlanes(display, image).planes[0];
      try {
        rom.fullFrames.edit(index, image);
      } catch (e) {
        // Only when the ROM has no encoding that can skip bytes (0x08-0x0B),
        // or the image doesn't fit where it is.
        expect(String(e), `image ${index}`).toMatch(/fit|encoding/);
        continue;
      }
      expect(
        WPCEdit.mergePlanes(display, rom.fullFrames.get(index)!).planes[0],
        `image ${index}`,
      ).toEqual(before);
      rom.revert();
    }
  }, 60_000);
});
