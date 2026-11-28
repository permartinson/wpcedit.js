/**
 * Each RomContext holds its own ROM and decoding state, so two ROMs can be
 * open at the same time. Uses Attack from Mars and Medieval Madness.
 * Skipped when the ROM files are missing.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { RomContext } from "../src/classes/RomContext.js";
import { DataTypes } from "../src/resources/Constants.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const files = ["mars1_1.rom", "mm_g11.1_0.rom"].map((name) => join(romDir, name));

function open(file: string) {
  const ctx = new RomContext();
  ctx.rom.setRom(new Uint8Array(readFileSync(file)));
  expect(ctx.parser.initTableAddrs(DataTypes.FontData)).toBe(0);
  expect(ctx.parser.preAnalyzeVariableSizedImageTable()).toBe(0);
  return ctx;
}

function fingerprint(ctx: RomContext, image: number) {
  ctx.decoder.decodeFullFrameGraphic(image);
  return createHash("sha1").update(ctx.ffData.planes.plane0.data).digest("hex");
}

describe.skipIf(!files.every(existsSync))("two ROMs at the same time", () => {
  test("decode the same images as one ROM at a time", () => {
    const alone = files.map((file) => {
      const ctx = open(file);
      return Array.from({ length: 50 }, (_, i) => fingerprint(ctx, i));
    });
    const [mars, mm] = files.map(open);
    for (let i = 0; i < 50; i++) {
      expect(fingerprint(mars, i)).toBe(alone[0][i]);
      expect(fingerprint(mm, i)).toBe(alone[1][i]);
    }
    expect(alone[0]).not.toEqual(alone[1]);
    expect(mars.rom.size).not.toBe(0);
    expect(mars.vsData.tableAddress).not.toBe(mm.vsData.tableAddress);
  });
});
