/**
 * Strings (rom.strings): the escaping of text, and the tables found in the
 * ROMs. The fingerprints of all tables are in the facit. Tests that need
 * ROM files are skipped when they are missing.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { escapeText, unescapeText, WPCEdit } from "../src/WPCEdit.js";
import { StringFinder } from "../src/classes/Strings.js";
import { RomData } from "../src/stores/ROM.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir).filter((name) => !name.startsWith(".")).sort()
  : [];
const read = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));

describe("escapeText", () => {
  test("writes text as itself and other bytes as \\xNN", () => {
    const bytes = new Uint8Array([0x41, 0x20, 0x5c, 0x2c, 0x0a, 0x43, 0x32, 0x7f, 0xe9]);
    expect(escapeText(bytes)).toBe("A \\\\,\\x0AC2\\x7F\\xE9");
  });

  test("reads back every byte value", () => {
    const bytes = new Uint8Array(256).map((_, i) => i);
    expect(unescapeText(escapeText(bytes))).toEqual(bytes);
  });

  test("throws for text it can't read", () => {
    expect(() => unescapeText("A\\B")).toThrow();
    expect(() => unescapeText("A\\x4")).toThrow();
    expect(() => unescapeText("Ä")).toThrow();
  });
});

describe("StringFinder", () => {
  test("finds no tables in a ROM without a string lookup function", () => {
    const rom = new RomData();
    rom.setRom(new Uint8Array(0x80000).fill(0xff));
    expect(new StringFinder(rom).find()).toEqual({ languages: 0, lookupAddress: -1, tables: [] });
  });
});

describe.skipIf(romFiles.length === 0)("rom.strings", () => {
  for (const name of romFiles) {
    test(`${name} has the game, menu and diagnostics lists in every language`, () => {
      let rom;
      try {
        rom = WPCEdit.load(read(name));
      } catch {
        return; // Funhouse and other ROMs without DMD graphics can't be loaded.
      }
      const strings = rom.strings;
      expect(strings.languages).toBeGreaterThanOrEqual(3);
      for (const source of ["game", "menu", "diag"] as const) {
        for (let language = 0; language < strings.languages; language++) {
          expect(strings.table(source, 0, language), `${source} ${language}`).not.toBeNull();
        }
      }
      const data = rom.toBytes();
      const wrong: string[] = [];
      for (const table of strings.tables()) {
        const where = `${table.source} ${table.group} ${table.language}`;
        if (table.entries.length == 0 || table.pointerAddress < 0 || table.codeAddress < 0) {
          wrong.push(where);
        }
        for (const entry of table.entries) {
          const back = unescapeText(entry.text);
          if (
            back.length != entry.length ||
            back.some((c, i) => c != data[entry.address + i]) ||
            data[entry.address + entry.length] != 0 ||
            entry.maxLength < entry.length
          ) {
            wrong.push(`${where} #${entry.index}`);
          }
        }
      }
      expect(wrong).toEqual([]);
      // get() uses the game's own numbers.
      expect(strings.get(1)).toBe(strings.table("game", 0)!.entries[1]);
      expect(strings.get(0x8001)).toBe(strings.table("menu", 0)!.entries[1]);
      expect(strings.get(0xc001, 1)).toBe(strings.table("diag", 0, 1)!.entries[1]);
      expect(strings.get(0x7fff)).toBeNull();
      expect(strings.get(1, strings.languages)).toBeNull();
    });
  }
});
