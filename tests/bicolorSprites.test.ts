/**
 * Bi-color sprites with a pointer to their other plane (header byte 0xFE).
 * Uses Attack from Mars (mars1_1), where sprite 2 in table 34 is one of
 * them. Skipped when the ROM file is missing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { legacy } from "../src/stores/Legacy.js";
import { PlaneStatuses } from "../src/resources/Constants.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFile = join(romDir, "mars1_1.rom");

describe.skipIf(!existsSync(romFile))("bi-color sprites (0xFE)", () => {
  test("decode both planes of sprite 34/2 in Attack from Mars", () => {
    WPCEdit.setRom(new Uint8Array(readFileSync(romFile)));
    WPCEdit.variableSizedImage.table = 34;
    WPCEdit.variableSizedImage.index = 2;
    const plane = WPCEdit.variableSizedImage.plane;
    expect([plane.width, plane.height]).toEqual([42, 31]);
    expect(plane.image.some((byte) => byte != 0)).toBe(true);
    const planes = legacy.ctx.vsData.planes;
    expect(planes.plane1.status).toBe(PlaneStatuses.Valid);
    expect(planes.plane1.data.some((byte) => byte != 0)).toBe(true);
  });
});

describe.skipIf(!existsSync(romFile))("bi-color sprites (0xFF)", () => {
  test("read plane 0 right after plane 1, like DMD.cpp", () => {
    const rom = WPCEdit.load(new Uint8Array(readFileSync(romFile)));
    const bytes = rom.toBytes();
    const sprite = rom.fonts[34].glyph(1)!;
    expect(bytes[sprite.address]).toBe(0xff);
    expect([sprite.width, sprite.height]).toEqual([42, 31]);
    const size = sprite.bytesPerRow * sprite.height;
    const start = sprite.address + 5; // after the header
    expect(sprite.planes[1]).toEqual(bytes.slice(start, start + size));
    expect(sprite.planes[0]).toEqual(bytes.slice(start + size, start + 2 * size));
  });
});
