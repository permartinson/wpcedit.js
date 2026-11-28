/**
 * Stepping through fonts and sprites with next() and prev(). Uses Attack
 * from Mars (mars1_1). Skipped when the ROM file is missing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { DataParser } from "../src/classes/DataParser.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFile = join(romDir, "mars1_1.rom");

describe.skipIf(!existsSync(romFile))("prev()", () => {
  test("goes from the first image of a table to the last image of the table before", () => {
    WPCEdit.setRom(new Uint8Array(readFileSync(romFile)));
    const images = WPCEdit.variableSizedImage;
    const lastOfTable0 = DataParser.getLastImageIndex(0, 0).last;
    images.table = 1;
    images.index = DataParser.getFirstImageIndex(1);
    expect(images.plane.width).toBeGreaterThan(0); // decode the current image, like the app
    images.prev(1);
    expect(images.table).toBe(0);
    expect(images.index).toBe(lastOfTable0);
    expect(lastOfTable0).toBeGreaterThan(0);
  });
});
