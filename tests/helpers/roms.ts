/**
 * The ROM files for the tests: in ./roms (ignored by git), or in the folder
 * that WPCEDIT_ROMS points to. Tests that need a missing ROM are skipped.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { WPCEdit } from "../../src/WPCEdit.js";
import type { Rom } from "../../src/WPCEdit.js";

export const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "..", "roms"));

export const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

export const hasRom = (name: string) => existsSync(join(romDir, name));

export const readRom = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));

/** The ROM, or null for ROMs without DMD graphics, such as Funhouse, which can't be loaded. */
export function loadRom(name: string): Rom | null {
  try {
    return WPCEdit.load(readRom(name));
  } catch {
    return null;
  }
}
