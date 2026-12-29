/**
 * The ROM files for the tests: in ./roms (ignored by git), or in the folder
 * that WPCEDIT_ROMS points to. Tests that need a missing ROM are skipped.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { WPCEdit } from "../../src/WPCEdit.js";
import type { Rom } from "../../src/WPCEdit.js";
import { knownRoms } from "./knownRoms.js";

export const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "..", "roms"));

export const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

export const hasRom = (name: string) => existsSync(join(romDir, name));

export const readRom = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));

/** The first 10 characters of the SHA-1 of a ROM. */
export const romId = (data: Uint8Array) =>
  createHash("sha1").update(data).digest("hex").slice(0, 10);

/** The ROMs with images and fonts: all but the known games without full frame images. */
export const graphicRoms = romFiles.filter((name) => {
  const known = knownRoms.get(romId(readRom(name)));
  return known === undefined || known.counts.fullFrames > 0;
});

/** The ROM. One that can't be loaded is an error, not something to skip. */
export const loadRom = (name: string): Rom => WPCEdit.load(readRom(name));
