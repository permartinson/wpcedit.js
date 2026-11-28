/**
 * Bi-color sprites with a pointer to their other plane (header byte 0xFE).
 * Uses Attack from Mars (mars1_1), where sprite 2 in table 34 is one of
 * them. Skipped when the ROM file is missing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { VariableSizedImageData } from "../src/stores/VariableSizedImageData.js";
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
    const planes = VariableSizedImageData.planes;
    expect(planes.plane1.status).toBe(PlaneStatuses.Valid);
    expect(planes.plane1.data.some((byte) => byte != 0)).toBe(true);
  });
});
