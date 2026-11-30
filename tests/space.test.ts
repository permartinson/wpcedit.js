/**
 * The map of the ROM (rom.space) and new strings (rom.strings.add()).
 * Tests that need ROM files are skipped when they are missing.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir).filter((name) => !name.startsWith(".")).sort()
  : [];
const read = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));
const PAGE = 0x4000;

function load(name: string): Rom | null {
  try {
    return WPCEdit.load(read(name));
  } catch {
    return null; // Funhouse and other ROMs without DMD graphics can't be loaded.
  }
}

describe.skipIf(romFiles.length === 0)("rom.space", () => {
  for (const file of romFiles) {
    test(`${file}: the areas cover the ROM, and free space follows the rule`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const data = rom.toBytes();
      const fixedStart = data.length - 0x8000;
      const areas = rom.space.areas();
      // In order, without gaps or overlaps.
      expect(areas[0].start).toBe(0);
      expect(areas[areas.length - 1].end).toBe(data.length);
      for (let i = 1; i < areas.length; i++) {
        expect(areas[i].start).toBe(areas[i - 1].end);
      }
      const wrong: string[] = [];
      const used = areas.filter((a) => a.kind == "used");
      for (const area of rom.space.free()) {
        const where = `0x${area.start.toString(16)}-0x${area.end.toString(16)}`;
        // Only banked pages, at least 16 bytes of 0xFF, up to the end of the page.
        if (
          area.start >= fixedStart ||
          area.end - area.start < 16 ||
          area.end % PAGE != 0 ||
          Math.floor(area.start / PAGE) != Math.floor((area.end - 1) / PAGE) ||
          data.subarray(area.start, area.end).some((c) => c != 0xff) ||
          // 16 bytes margin of 0xFF before it.
          data.subarray(area.start - 16, area.start).some((c) => c != 0xff)
        ) {
          wrong.push(where);
        }
        if (used.some((u) => u.start < area.end && u.end > area.start)) {
          wrong.push(`${where} overlaps`);
        }
      }
      expect(wrong).toEqual([]);
      const summary = rom.space.summary();
      expect(summary.used + summary.free + summary.unknown).toBe(data.length);
      expect(summary.pages.length).toBe(data.length / PAGE);
      expect(summary.pages.reduce((sum, p) => sum + p.free, 0)).toBe(summary.free);
      expect(summary.pages[summary.pages.length - 1].wpcPage).toBe(0xff);
      // Every string and table is in used space.
      for (const table of rom.strings.tables()) {
        for (const entry of table.entries) {
          const area = areas.find((a) => a.start <= entry.address && a.end > entry.address)!;
          expect(area.kind).toBe("used");
        }
      }
    });
  }
});

describe.skipIf(romFiles.length === 0)("rom.strings.add", () => {
  for (const file of romFiles) {
    test(`${file}: a longer text is added in free space and a string is moved to it`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      // A string in the game list whose page has free space.
      const entry = rom.strings
        .table("game", 0)!
        .entries.find((e) => e.length >= 2 && rom.space.free(Math.floor(e.address / PAGE)).length > 0);
      if (entry === undefined) {
        return;
      }
      const page = Math.floor(entry.address / PAGE);
      const freeBefore = rom.space.summary().pages[page].free;
      const text = entry.text + " AND MORE";
      const address = rom.strings.add(text, page);
      expect(Math.floor(address / PAGE)).toBe(page);
      expect(rom.space.summary().pages[page].free).toBe(freeBefore - text.length - 1);
      const area = rom.space.areas().find((a) => a.start <= address && a.end > address)!;
      expect(area).toMatchObject({ kind: "used", use: "changed" });
      // Nothing points to it yet, so rom.strings doesn't have it.
      expect(rom.strings.usages(address)).toEqual([]);
      const moved = rom.strings.move(entry, address);
      expect(moved.entry.text).toBe(text);
      expect(rom.strings.table("game", 0)!.entries[entry.index].text).toBe(text);
      // Only the new string and the pointer changed.
      const data = rom.toBytes();
      for (let i = 0; i < data.length; i++) {
        if (data[i] != original[i]) {
          const inString = i >= address && i <= address + text.length;
          const inPointer = i == entry.pointerAddress || i == entry.pointerAddress + 1;
          expect(inString || inPointer, `0x${i.toString(16)}`).toBe(true);
        }
      }
      // A second string goes right after the first.
      expect(rom.strings.add("X", page)).toBe(address + text.length + 1);
      rom.revert();
      expect(rom.space.summary().pages[page].free).toBe(freeBefore);
    });

    test(`${file}: no room, a 0x00 or the fixed area changes nothing`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const original = rom.toBytes();
      const summary = rom.space.summary();
      const fixedPage = summary.pages.length - 1;
      expect(() => rom.strings.add("A", fixedPage)).toThrow(/no free space/);
      const page = summary.pages.find((p) => p.free > 0)?.page;
      if (page !== undefined) {
        expect(() => rom.strings.add("A\\x00", page)).toThrow(/0x00/);
        expect(() => rom.strings.add("X".repeat(256), page)).toThrow(/255/);
      }
      const small = summary.pages.find((p) => p.free > 0 && p.free < 200);
      if (small !== undefined) {
        expect(() => rom.strings.add("X".repeat(small.free), small.page)).toThrow(/no free space/);
      }
      expect(rom.toBytes()).toEqual(original);
      expect(rom.isModified).toBe(false);
    });
  }
});
