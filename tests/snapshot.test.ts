/**
 * Snapshot tests (also called "golden master" tests).
 *
 * For every ROM file in the ROM folder, this test decodes everything the
 * library can decode today (images, fonts, string tables, scores, high
 * scores, sound calls, button codes, lamps, switches, solenoids and
 * adjustments), through WPCEdit.load(), and compares a fingerprint of each result with a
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
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { DmdImage, Rom } from "../src/WPCEdit.js";
import { loadRom, readRom, romDir, romFiles, romId } from "./helpers/roms.js";

const snapshotDir = join(__dirname, "snapshots");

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

// A glyph that can't be decoded is null. The snapshots were made when it was
// an empty image without a size or an address.
const missingGlyph = fingerprint(zeros, zeros, zeros, zeros, 0, 0, 0, 0, 255, -1);

function describeRom(rom: Rom) {
  const ctx = rom.context;

  const summary = {
    romSha1: createHash("sha1").update(rom.toBytes()).digest("hex"),
    status: { error: false, msg: "" },
    size: hex(rom.size),
    basePage: hex(ctx.rom.addresses.firstWpcPage),
    fontTableAddress: hex(rom.fontTable.address),
    graphicsTableAddress: hex(rom.graphicsTable.address),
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
    const glyphs = [...font].map(([, glyph]) => (glyph ? imageFingerprint(glyph) : missingGlyph));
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

  // Game: the version and number as they are, the rest as fingerprints.
  const { game, highScores } = rom;
  const text = (value: string | undefined) => new TextEncoder().encode(value ?? "-");
  const gameLines = [
    `name ${fingerprint(text(game.name))}, number ${game.number}, version ${game.version} (${game.versionStyle})`,
    `high scores (${highScores.count}, unit ${highScores.unit}): ${fingerprint(
      ...[...highScores].flatMap(({ initials, score, minScore, maxScore }) => [
        text(initials),
        score,
        minScore,
        maxScore,
      ]),
    )}`,
    `in some countries (${highScores.variants.length}): ${fingerprint(...highScores.variants.flat())}`,
  ];

  // Scores: the number of them, and a fingerprint of all.
  const scoreLine = `${rom.scores.count} scores: ${fingerprint(...[...rom.scores].flat())}`;

  // Sound calls: the number of them, and a fingerprint of all.
  const soundCallLine = `${rom.soundCalls.count} sound calls: ${fingerprint(
    ...[...rom.soundCalls].flatMap(({ address, isList, tracks }) => [
      address,
      Number(isList),
      ...tracks,
    ]),
  )}`;

  // Button codes: the number of them, and a fingerprint of all.
  const { buttonCodes } = rom;
  const buttonCodeLine = `${buttonCodes.length} button codes: ${fingerprint(
    ...buttonCodes.flatMap(({ numbers, form, address, handlerAddress }) => [
      ...numbers,
      text(form),
      address,
      handlerAddress,
    ]),
  )}`;

  // Lamps, switches and solenoids: the number of each, and a fingerprint of all.
  const { lamps, switches, solenoids, illumination } = rom;
  const hardwareLines = [
    `${lamps.length} lamps: ${fingerprint(
      ...lamps.flatMap(({ number, name }) => [number ?? -1, text(name)]),
    )}`,
    `${switches.length} switches: ${fingerprint(
      ...switches.flatMap(({ id, name, isNormallyClosed, handlerAddress, handlerParameter }) => [
        text(id),
        text(name),
        isNormallyClosed === undefined ? -1 : Number(isNormallyClosed),
        handlerAddress ?? -1,
        handlerParameter ?? -1,
      ]),
    )}`,
    `${solenoids.length} solenoids: ${fingerprint(
      ...solenoids.flatMap(({ number, name, isFlasher }) => [
        number,
        text(name),
        Number(isFlasher),
      ]),
    )}`,
    `${illumination.length} strings of illumination: ${fingerprint(
      ...illumination.flatMap(({ number, name }) => [number, text(name)]),
    )}`,
  ];

  // Adjustments: one line per group, with a fingerprint of each.
  const adjustmentLine = (group: "game" | "standard") => {
    const adjustments = rom.adjustments[group];
    const fingerprints = adjustments.map(({ name, choices, defaultDependsOn, ...values }) => {
      const { defaultValue, defaultVariants, min, max, step, format } = values;
      const numbers = [min, max, step, defaultValue, ...defaultVariants];
      const texts = [name, defaultDependsOn, ...(choices ?? []), ...numbers.map(format)];
      return fingerprint(...numbers, ...texts.map(text));
    });
    return `${group} (${adjustments.length}): ${fingerprints.join(" ")}`;
  };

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
    "# Game",
    ...gameLines,
    "",
    "# Scores",
    scoreLine,
    "",
    "# Sound calls",
    soundCallLine,
    "",
    "# Button codes",
    buttonCodeLine,
    "",
    "# Hardware",
    ...hardwareLines,
    "",
    "# Adjustments",
    adjustmentLine("game"),
    adjustmentLine("standard"),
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
      await expect(describeRom(loadRom(name))).toMatchFileSnapshot(
        join(snapshotDir, `${romId(readRom(name))}.txt`),
      );
    });
  }
});
