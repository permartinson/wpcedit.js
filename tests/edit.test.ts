/**
 * Changing strings: rom.strings.usages(), edit() and move(). Every change
 * is checked against the bytes of the original ROM: only the expected
 * bytes may differ. Tests that need ROM files are skipped when they are
 * missing.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom, RomString, StringTable } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];
const read = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));

function load(name: string): Rom | null {
  try {
    return WPCEdit.load(read(name));
  } catch {
    return null; // Funhouse and other ROMs without DMD graphics can't be loaded.
  }
}

/** The positions where two byte arrays differ. */
function differences(a: Uint8Array, b: Uint8Array): number[] {
  const found: number[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] != b[i]) {
      found.push(i);
    }
  }
  return found;
}

const name = (table: StringTable, entry: RomString) =>
  `${table.source}/${table.group}/${table.language}#${entry.index}`;

describe.skipIf(romFiles.length === 0)("rom.strings.usages", () => {
  for (const file of romFiles) {
    test(`${file}: every string is among its own usages, which all point to the same place`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const wrong: string[] = [];
      let shared = 0;
      for (const table of rom.strings.tables()) {
        for (const entry of table.entries) {
          const usages = rom.strings.usages(entry);
          if (
            !usages.some((u) => u.entry === entry) ||
            usages.some((u) => u.entry.address != entry.address)
          ) {
            wrong.push(name(table, entry));
          }
          if (usages.length > 1) {
            shared++;
          }
        }
      }
      expect(wrong).toEqual([]);
      // Untranslated texts point to the English string in every ROM.
      expect(shared).toBeGreaterThan(0);
      expect(rom.strings.usages(-1)).toEqual([]);
    });

    test(`${file}: every string's pointer holds its address`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const data = rom.toBytes();
      const fixedStart = data.length - 0x8000;
      const wrong: string[] = [];
      for (const table of rom.strings.tables()) {
        for (const entry of table.entries) {
          const wpc = (data[entry.pointerAddress] << 8) | data[entry.pointerAddress + 1];
          const expected =
            entry.address >= fixedStart
              ? 0x8000 + entry.address - fixedStart
              : 0x4000 + (entry.address % 0x4000);
          if (wpc != expected) {
            wrong.push(name(table, entry));
          }
        }
      }
      expect(wrong).toEqual([]);
    });
  }
});

describe.skipIf(romFiles.length === 0)("rom.strings.edit", () => {
  for (const file of romFiles) {
    test(`${file}: a shorter text changes only the string's room, for every string that shares it`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      // The most shared string in the game list, so that the test also
      // covers strings in other tables and languages.
      const entry = [...rom.strings.table("game", 0)!.entries]
        .filter((e) => e.length >= 2)
        .sort((a, b) => rom.strings.usages(b).length - rom.strings.usages(a).length)[0];
      const shared = rom.strings.usages(entry).map((u) => name(u.table, u.entry));
      const changed = rom.strings.edit(entry, "A\\x2C");
      expect(changed.map((u) => name(u.table, u.entry))).toEqual(shared);
      expect(changed.every((u) => u.entry.text == "A\\x2C" || u.entry.text == "A,")).toBe(true);
      expect(rom.strings.table("game", 0)!.entries[entry.index].text).toBe("A,");
      expect(rom.strings.table("game", 0)!.entries[entry.index].maxLength).toBe(entry.maxLength);
      expect(rom.isModified).toBe(true);
      const data = rom.toBytes();
      // "A," then 0x00 in the rest of the room.
      expect([...data.subarray(entry.address, entry.address + entry.maxLength + 1)]).toEqual([
        0x41,
        0x2c,
        ...new Array(entry.maxLength - 1).fill(0),
      ]);
      for (const i of differences(original, data)) {
        expect(i).toBeGreaterThanOrEqual(entry.address);
        expect(i).toBeLessThanOrEqual(entry.address + entry.maxLength);
      }
      // All other strings are the same.
      const tables = (r: Rom) =>
        r.strings
          .tables()
          .flatMap((t) => t.entries.filter((e) => e.address != entry.address).map((e) => e.text));
      expect(tables(rom)).toEqual(tables(WPCEdit.load(original)));
    });

    test(`${file}: a text that doesn't fit, or has a 0x00, changes nothing`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      const entry = rom.strings.get(1)!;
      expect(() => rom.strings.edit(entry, "X".repeat(entry.maxLength + 1))).toThrow(/fit/);
      expect(() => rom.strings.edit(entry, "A\\x00B")).toThrow(/0x00/);
      expect(() => rom.strings.edit(entry, "Ä")).toThrow();
      expect(differences(original, rom.toBytes())).toEqual([]);
      expect(rom.isModified).toBe(false);
    });

    test(`${file}: the same text again changes nothing but 0xFF padding`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      for (const table of rom.strings.tables().slice(0, 2)) {
        for (const entry of table.entries.slice(0, 10)) {
          rom.strings.edit(entry, entry.text);
        }
      }
      for (const i of differences(original, rom.toBytes())) {
        expect(original[i]).toBe(0xff);
      }
    });

    test(`${file}: a code string that would no longer be found changes nothing`, () => {
      const rom = load(file);
      const code = rom?.strings.table("code", 0, null);
      if (rom == null || code == null) {
        return;
      }
      const original = rom.toBytes();
      // The library only takes display text (no lower case) as code strings.
      expect(() => rom.strings.edit(code.entries[0], "x")).toThrow(/stop finding/);
      expect(differences(original, rom.toBytes())).toEqual([]);
      expect(rom.strings.table("code", 0, null)!.entries.length).toBe(code.entries.length);
      expect(rom.isModified).toBe(false);
    });

    test(`${file}: the checksum can be made valid again after an edit`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const version = Number((rom.checksum.stored & 0xff).toString(16));
      if (Number.isNaN(version) || !rom.checksum.isValid) {
        return; // update() takes the version as decimal digits of the hex value.
      }
      rom.strings.edit(rom.strings.get(1)!, "A");
      expect(rom.checksum.isValid).toBe(false);
      rom.checksum.update(version);
      expect(rom.checksum.isValid).toBe(true);
      expect(rom.checksum.stored & 0xff).toBe(WPCEdit.load(read(file)).checksum.stored & 0xff);
      expect(rom.strings.get(1)!.text).toBe("A");
    });
  }

  test("throws for a string that isn't in the ROM", () => {
    const rom = load(romFiles[0])!;
    const entry = { ...rom.strings.get(1)!, address: 3 };
    expect(() => rom.strings.edit(entry, "A")).toThrow(/No known string/);
  });
});

describe.skipIf(romFiles.length === 0)("rom.strings.move", () => {
  for (const file of romFiles) {
    test(`${file}: points a translated string to the English one and back, changing only the pointer`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      const english = rom.strings.table("game", 0, 0)!;
      const german = rom.strings.table("game", 0, 1)!;
      const page = (a: number) => Math.floor(a / 0x4000);
      const entry = german.entries.find(
        (e) =>
          e.address != english.entries[e.index].address &&
          page(e.address) == page(english.entries[e.index].address),
      );
      if (entry === undefined) {
        return;
      }
      const target = english.entries[entry.index];
      const moved = rom.strings.move(entry, target.address);
      expect(moved.entry.text).toBe(target.text);
      expect(moved.entry.pointerAddress).toBe(entry.pointerAddress);
      expect(rom.strings.get(entry.index, 1)!.text).toBe(target.text);
      expect(rom.strings.usages(target).map((u) => u.entry)).toContain(moved.entry);
      expect(
        differences(original, rom.toBytes()).every(
          (i) => i == entry.pointerAddress || i == entry.pointerAddress + 1,
        ),
      ).toBe(true);
      // Back again: the old string is still known, though nothing pointed to it.
      rom.strings.move(moved.entry, entry.address);
      expect(differences(original, rom.toBytes())).toEqual([]);
    });

    test(`${file}: refuses places that aren't the start of a string in the same page`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      const entry = rom.strings.get(1)!;
      const otherPage = (entry.address + 0x4000) % (original.length - 0x8000);
      expect(() => rom.strings.move(entry, otherPage)).toThrow(/same page/);
      expect(() => rom.strings.move(entry, original.length)).toThrow(/not a position/);
      const longer = rom.strings.table("game", 0)!.entries.find((e) => e.length >= 3)!;
      expect(() => rom.strings.move(longer, longer.address + 1)).toThrow(/start of/);
      expect(differences(original, rom.toBytes())).toEqual([]);
    });

    test(`${file}: a code string can be moved to itself, but not onto a table string`, () => {
      const rom = load(file);
      const code = rom?.strings.table("code", 0, null);
      if (rom == null || code == null) {
        return;
      }
      const original = rom.toBytes();
      const entry = code.entries[0];
      expect(rom.strings.move(entry, entry.address).entry.text).toBe(entry.text);
      const page = (a: number) => (a >= original.length - 0x8000 ? -1 : Math.floor(a / 0x4000));
      const table = rom.strings
        .tables()
        .flatMap((t) => (t.source == "code" ? [] : t.entries))
        .find((e) => page(e.address) == page(entry.address));
      if (table !== undefined) {
        // The library leaves out code strings that are also in a table.
        expect(() => rom.strings.move(entry, table.address)).toThrow(/stop finding/);
      }
      expect(differences(original, rom.toBytes())).toEqual([]);
    });
  }
});

// Indiana Jones L-7, with the string Garrett Lee's notes use as an example.
const indianaJones = romFiles.find(
  (file) =>
    createHash("sha1").update(read(file)).digest("hex") ==
    "b47ab064ff954bd182919f714ed8930cf0bed896",
);

describe.skipIf(indianaJones === undefined)("Indiana Jones L-7", () => {
  test('"GAME OVER" becomes "GAME DONE" in English only', () => {
    const rom = WPCEdit.load(read(indianaJones!));
    const changed = rom.strings.edit(rom.strings.get(0x0f)!, "GAME DONE");
    expect(changed.map((u) => `${u.table.source}/${u.table.language}`)).toEqual(["game/0"]);
    expect(rom.strings.get(0x0f)!.text).toBe("GAME DONE");
    expect(rom.strings.get(0x0f, 1)!.text).toBe("SPIELENDE");
    expect(differences(read(indianaJones!), rom.toBytes())).toEqual([
      0x10fe6, 0x10fe7, 0x10fe8, 0x10fe9,
    ]);
  });
});
