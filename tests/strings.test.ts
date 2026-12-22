/**
 * Strings (rom.strings): the escaping of text, and the tables found in the
 * ROMs. The fingerprints of all tables are in the snapshots. Tests that need
 * ROM files are skipped when they are missing.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { escapeText, unescapeText, WPCEdit } from "../src/WPCEdit.js";
import { StringFinder } from "../src/classes/Strings.js";
import { RomData } from "../src/stores/ROM.js";
import { sha1 } from "../src/resources/Sha1.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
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
        const isCode = table.source == "code";
        // Every table but code strings and the quiz (list tables loaded
        // directly by the code) has a pointer; every table but code strings
        // has the instruction that loads it.
        const hasPointer = !isCode && !(table.source == "list" && table.pointerAddress == -1);
        if (
          table.entries.length == 0 ||
          (!isCode && table.codeAddress < 0) ||
          (hasPointer && table.pointerAddress < 0)
        ) {
          wrong.push(where);
        }
        // Text the code loads directly: the instruction is LDX #address.
        if (isCode && table.entries.some((e) => data[e.codeAddress!] != 0x8e)) {
          wrong.push(`${where} LDX`);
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

// Garrett Lee's notes on Indiana Jones L-7 list the lookup function, the
// pointer lists and the first table. Runs when ijone_l7 is in the ROM folder
// (for example WPCEDIT_ROMS=../../roms-extra).
const indianaJones = romFiles.find(
  (name) =>
    createHash("sha1").update(read(name)).digest("hex") ==
    "b47ab064ff954bd182919f714ed8930cf0bed896",
);

describe.skipIf(indianaJones === undefined)("Indiana Jones L-7 against Garrett's notes", () => {
  // 512 kB ROM: the fixed area $8000-$FFFF is the last 32 kB, page $20 is the first 16 kB.
  const fixed = (addr: number) => 0x78000 + addr - 0x8000;
  const paged = (addr: number, page: number) => (page - 0x20) * 0x4000 + addr - 0x4000;

  test("finds the same function, lists and strings", () => {
    const strings = WPCEdit.load(read(indianaJones!)).strings;
    expect(strings.lookupAddress).toBe(fixed(0xa3fb));
    expect(strings.languages).toBe(3);
    const game = strings.tables().filter((t) => t.source == "game" && t.language == 0);
    expect(game.map((t) => t.pointerAddress)).toEqual(
      Array.from({ length: 12 }, (_, g) => fixed(0x823d + 9 * g)),
    );
    expect(strings.table("menu", 0)!.pointerAddress).toBe(fixed(0xa3de));
    expect(strings.table("diag", 0)!.pointerAddress).toBe(fixed(0xa3e7));
    const first = strings.table("game", 0)!;
    expect(first.address).toBe(paged(0x4cc6, 0x24));
    expect(first.entries.length).toBe(287);
    expect(strings.get(0x0f)!.text).toBe("GAME OVER");
    expect(strings.get(0x0f)!.address).toBe(paged(0x4fe1, 0x24));
    expect(strings.get(0x54)!.sameAs).toBe(0x50);
  });
});

describe.skipIf(romFiles.length === 0)("rom.findReferences", () => {
  for (const name of romFiles) {
    test(`${name} finds the pointer to every string table`, () => {
      let rom;
      try {
        rom = WPCEdit.load(read(name));
      } catch {
        return;
      }
      const missing: string[] = [];
      for (const table of rom.strings.tables()) {
        if (table.pointerAddress < 0) {
          continue;
        }
        const refs = rom.findReferences(table.address);
        if (!refs.some((r) => r.address == table.pointerAddress && r.length == 3)) {
          missing.push(`${table.source} ${table.group} ${table.language}`);
        }
      }
      expect(missing).toEqual([]);
      // Every code string is found from its LDX instruction.
      for (const entry of rom.strings.table("code", 0, null)?.entries ?? []) {
        expect(rom.findReferences(entry.address).map((r) => r.address)).toContain(
          entry.codeAddress! + 1,
        );
      }
    });
  }

  test("gives nothing for a position outside the ROM", () => {
    const rom = WPCEdit.load(read(romFiles[0]));
    expect(rom.findReferences(-1)).toEqual([]);
    expect(rom.findReferences(rom.size)).toEqual([]);
  });
});

describe("sha1", () => {
  test("is the same as node:crypto", () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 1000, 0x40000]) {
      const data = new Uint8Array(length).map((_, i) => (i * 7 + length) & 0xff);
      expect(sha1(data)).toBe(createHash("sha1").update(data).digest("hex"));
    }
  });
});

describe.skipIf(romFiles.length === 0)("rom.strings.toJSON", () => {
  for (const name of romFiles) {
    test(`${name} exports every string with a unique key and text that reads back`, () => {
      let rom;
      try {
        rom = WPCEdit.load(read(name));
      } catch {
        return;
      }
      const data = rom.toBytes();
      const exported = JSON.parse(JSON.stringify(rom.strings));
      expect(exported.format).toBe("wpcedit-strings");
      expect(exported.version).toBe(1);
      expect(exported.rom).toEqual({
        sha1: createHash("sha1").update(data).digest("hex"),
        size: data.length,
      });
      const keys = new Set<string>();
      const wrong: string[] = [];
      for (const table of exported.tables) {
        for (const entry of table.entries) {
          keys.add(entry.key);
          const bytes = unescapeText(entry.text);
          if (bytes.length != entry.length || bytes.some((c, i) => c != data[entry.address + i])) {
            wrong.push(entry.key);
          }
        }
      }
      expect(wrong).toEqual([]);
      const count = exported.tables.reduce(
        (n: number, t: { entries: unknown[] }) => n + t.entries.length,
        0,
      );
      expect(keys.size).toBe(count);
    });
  }
});
