/**
 * Snapshot tests (also called "golden master" tests).
 *
 * For every ROM file in the ROM folder, this test decodes everything the
 * library can decode today (images, fonts and string tables), through
 * WPCEdit.load(), and compares a fingerprint of each result with a
 * saved snapshot file in tests/snapshots/. If a single pixel in a single image
 * changes, the test fails and the diff shows which image it was.
 *
 * Snapshot files are named after the first 10 characters of the ROM's SHA-1, so
 * the ROM files can be named anything. tests/snapshots/README.md lists which game
 * each file belongs to.
 *
 * ROM files are copyrighted and are NOT stored in the repository. Put them in
 * ./roms (ignored by git) or point WPCEDIT_ROMS to another folder. ROMs that
 * are missing are skipped.
 *
 * To regenerate the snapshots after an intended change: npm run test:update
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit, type DmdImage } from "../src/WPCEdit.js";
import type { RomContext } from "../src/classes/RomContext.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const snapshotDir = join(__dirname, "snapshots");

const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

const hex = (value: number) => "0x" + value.toString(16);
// A ROM position that may be missing (-1).
const position = (value: number) => (value < 0 ? "-" : hex(value));

function fingerprint(...parts: (Uint8Array | number)[]): string {
  const hash = createHash("sha1");
  for (const part of parts) {
    hash.update(part instanceof Uint8Array ? part : String(part) + ";");
  }
  return hash.digest("hex").slice(0, 12);
}

// Fonts and sprites have no mask or XOR data. The snapshots were made when they
// were 512 bytes of zeros, so they are fingerprinted as such.
const zeros = new Uint8Array(512);

// xOffset and yOffset (always 0 here) are part of the fingerprint, from
// when the snapshots were made with the old API.
function imageFingerprint(image: DmdImage): string {
  return fingerprint(
    image.planes[0],
    image.mask ?? zeros,
    image.xor ?? zeros,
    image.xorFlags ?? zeros,
    image.width,
    image.height,
    0,
    0,
    image.encoding,
    image.address,
  );
}

// A glyph that can't be decoded is null. The snapshot has a fingerprint of
// what the decoder left for it, so that is read from the decoding state.
function invalidFingerprint(ctx: RomContext): string {
  const vs = ctx.vsData;
  const plane = vs.planes.plane0;
  return fingerprint(
    plane.data,
    plane.skipped,
    plane.xorBits,
    zeros,
    vs.currentImageXSize,
    vs.currentImageYSize,
    0,
    0,
    plane.encoding,
    vs.address,
  );
}

function describeRom(data: Uint8Array) {
  const rom = WPCEdit.load(data);
  const ctx = rom.context;

  const summary = {
    romSha1: createHash("sha1").update(data).digest("hex"),
    status: { error: false, msg: "" },
    size: hex(rom.size),
    basePage: hex(ctx.rom.basePageIndex),
    fontTableAddress: hex(ctx.vsData.tableAddress),
    graphicsTableAddress: hex(ctx.ffData.tableAddress),
    checksum: {
      valid: rom.checksum.isValid,
      stored: hex(rom.checksum.stored),
      calculated: hex(rom.checksum.calculated),
      delta: hex(rom.checksum.delta),
    },
    fontCount: rom.fonts.length,
    fullFrameCount: rom.fullFrames.count,
    stringLanguages: rom.strings.languages,
    stringLookupAddress: hex(rom.strings.lookupAddress),
  };

  // Variable sized images (fonts and sprites): one line per font.
  const fonts: string[] = [];
  for (const font of rom.fonts) {
    const glyphs = [...font].map(([, glyph]) =>
      glyph ? imageFingerprint(glyph) : invalidFingerprint(ctx),
    );
    const indices = font.indices;
    const ranges = indices.length
      ? `${hex(indices[0])}-${hex(indices[indices.length - 1])}`
      : "empty";
    fonts.push(`font ${font.index} (${indices.length} chars, ${ranges}): ${glyphs.join(" ")}`);
  }

  // Full frame images: one line per image.
  const fullFrames: string[] = [];
  for (let index = 0; index < rom.fullFrames.count; index++) {
    fullFrames.push(`${index}: ${imageFingerprint(rom.fullFrames.get(index)!)}`);
  }

  // Strings: one line per table, with a fingerprint of all its strings.
  const strings: string[] = [];
  for (const table of rom.strings.tables()) {
    const parts: (Uint8Array | number)[] = [];
    for (const entry of table.entries) {
      parts.push(
        entry.index,
        entry.address,
        entry.bytes,
        entry.maxLength,
        entry.sameAs ?? -1,
        entry.codeAddress ?? -1,
      );
    }
    strings.push(
      `${table.source} ${table.group} ${table.language ?? "-"}: table ${position(table.address)}, pointer ${position(table.pointerAddress)}, ` +
        `code ${position(table.codeAddress)} (${table.entries.length} strings): ${fingerprint(...parts)}`,
    );
  }

  // Space: how much is used, free and unknown, and the free space per page.
  const space = rom.space.summary();
  const spaceLines = [
    `used ${space.used}, free ${space.free}, unknown ${space.unknown}`,
    ...space.pages
      .filter((p) => p.free > 0)
      .map((p) => `page ${p.page} (${hex(p.wpcPage)}): free ${p.free}`),
  ];

  return [
    JSON.stringify(summary, null, 2),
    "",
    "# Fonts",
    ...fonts,
    "",
    "# Full frame images",
    ...fullFrames,
    "",
    "# Strings",
    ...strings,
    "",
    "# Space",
    ...spaceLines,
    "",
  ].join("\n");
}

describe("snapshot", () => {
  if (romFiles.length === 0) {
    test.skip(`no ROM files found in ${romDir}`, () => {});
    return;
  }

  for (const name of romFiles) {
    test(name, async () => {
      const data = new Uint8Array(readFileSync(join(romDir, name)));
      const id = createHash("sha1").update(data).digest("hex").slice(0, 10);
      await expect(describeRom(data)).toMatchFileSnapshot(join(snapshotDir, `${id}.txt`));
    });
  }
});
