/**
 * The map of the ROM (rom.space) and new strings (rom.strings.add()).
 * Tests that need ROM files are skipped when they are missing.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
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
        .entries.find(
          (e) => e.length >= 2 && rom.space.free(Math.floor(e.address / PAGE)).length > 0,
        );
      if (entry === undefined) {
        return;
      }
      const page = Math.floor(entry.address / PAGE);
      const freeBefore = rom.space.summary().pages[page].free;
      const text = entry.text + " AND MORE";
      const address = rom.strings.add(text, page);
      expect(Math.floor(address / PAGE)).toBe(page);
      // The first string in the page comes after the 8-byte marker.
      expect(rom.space.marker(page)).toBe(address - 8);
      expect(rom.space.summary().pages[page].free).toBe(freeBefore - 8 - text.length - 1);
      const area = rom.space.areas().find((a) => a.start <= address && a.end > address)!;
      expect(area).toEqual({
        start: address - 8,
        end: address + text.length + 1,
        kind: "used",
        use: "added",
      });
      // Nothing points to it yet, so rom.strings doesn't have it.
      expect(rom.strings.usages(address)).toEqual([]);
      const moved = rom.strings.move(entry, address);
      expect(moved.entry.text).toBe(text);
      expect(rom.strings.table("game", 0)!.entries[entry.index].text).toBe(text);
      // Only the marker, the new string and the pointer changed.
      const data = rom.toBytes();
      for (let i = 0; i < data.length; i++) {
        if (data[i] != original[i]) {
          const inString = i >= address - 8 && i <= address + text.length;
          const inPointer = i == entry.pointerAddress || i == entry.pointerAddress + 1;
          expect(inString || inPointer, `0x${i.toString(16)}`).toBe(true);
        }
      }
      // A second string goes right after the first.
      expect(rom.strings.add("X", page)).toBe(address + text.length + 1);
      rom.revert();
      expect(rom.space.summary().pages[page].free).toBe(freeBefore);
      expect(rom.space.marker(page)).toBe(-1);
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

/** The bytes of a marker, written out by hand to check the library. */
function marker(position: number, wpcPage: number): number[] {
  const wpc = 0x4000 + (position % PAGE);
  return [0x57, 0x50, 0x43, 0x45, 1, wpcPage, wpc >> 8, wpc & 0xff];
}

const escaped = (bytes: number[]) =>
  bytes.map((b) => `\\x${b.toString(16).padStart(2, "0")}`).join("");

describe.skipIf(romFiles.length === 0)("the marker of added strings", () => {
  for (const file of romFiles) {
    test(`${file}: no page has a marker, and none of the ROM has WPCE`, () => {
      const rom = load(file);
      if (rom === null) {
        return;
      }
      const text = Buffer.from(rom.toBytes()).toString("latin1");
      expect(text.includes("WPCE")).toBe(false);
      const pages = rom.space.summary().pages;
      expect(pages.filter((p) => rom.space.marker(p.page) >= 0)).toEqual([]);
      expect(rom.space.areas().some((a) => a.use == "added")).toBe(false);
    });
  }

  // One ROM is enough for the rest: the rules don't depend on the game.
  const file = romFiles.find((name) => load(name) !== null);

  test.skipIf(file === undefined)(
    "add() writes the marker once, and it is known again after loading",
    () => {
      const rom = load(file!)!;
      const entry = rom.strings
        .table("game", 0)!
        .entries.find(
          (e) => e.length >= 2 && rom.space.free(Math.floor(e.address / PAGE)).length > 0,
        )!;
      const page = Math.floor(entry.address / PAGE);
      const wpcPage = rom.space.summary().pages[page].wpcPage;
      const freeStart = rom.space.free(page)[0].start;
      const first = rom.strings.add("FIRST", page);
      expect(first).toBe(freeStart + 8);
      expect([...rom.toBytes().subarray(freeStart, freeStart + 8)]).toEqual(
        marker(freeStart, wpcPage),
      );
      const second = rom.strings.add("SECOND", page);
      expect(second).toBe(first + 6);
      rom.strings.move(entry, second);
      const freeAfter = rom.space.summary().pages[page].free;

      // Saved and loaded again: the marker is found, the area is added, and
      // free space starts right after the last string, without a new margin.
      const again = WPCEdit.load(rom.toBytes());
      expect(again.space.marker(page)).toBe(freeStart);
      const area = again.space.areas().find((a) => a.start <= first && a.end > first)!;
      expect(area).toEqual({ start: freeStart, end: second + 7, kind: "used", use: "added" });
      expect(again.space.free(page)[0].start).toBe(second + 7);
      expect(again.space.summary().pages[page].free).toBe(freeAfter);
      expect(again.strings.table("game", 0)!.entries[entry.index].text).toBe("SECOND");
      // The next string goes right after, with no new marker.
      expect(again.strings.add("THIRD", page)).toBe(second + 7);
      expect(again.space.marker(page)).toBe(freeStart);
    },
  );

  test.skipIf(file === undefined)(
    "a marker in the wrong place, or with other bytes after it, isn't one",
    () => {
      const rom = load(file!)!;
      const page = rom.space.summary().pages.find((p) => p.free > 64)!;
      const start = rom.space.free(page.page)[0].start;
      const freeBefore = page.free;
      const check = (bytes: number[], at = start) => {
        const data = rom.toBytes();
        data.set(bytes, at);
        const other = WPCEdit.load(data);
        return other.space.marker(page.page);
      };
      // The right marker, alone and followed by a string.
      expect(check(marker(start, page.wpcPage))).toBe(start);
      expect(check([...marker(start, page.wpcPage), 0x41, 0x00])).toBe(start);
      // Its own address or page wrong, another version, or not ending with 0x00.
      expect(check(marker(start + 1, page.wpcPage))).toBe(-1);
      expect(check(marker(start, page.wpcPage + 1))).toBe(-1);
      expect(check([0x57, 0x50, 0x43, 0x45, 2, ...marker(start, page.wpcPage).slice(5)])).toBe(-1);
      expect(check([...marker(start, page.wpcPage), 0x41])).toBe(-1);
      // A ROM with a wrong marker gets the free space of the normal rule.
      const data = rom.toBytes();
      data.set(marker(start + 1, page.wpcPage), start);
      expect(WPCEdit.load(data).space.summary().pages[page.page].free).toBe(freeBefore - 8 - 16);
    },
  );

  test.skipIf(file === undefined)("edit() and add() refuse text that would be a marker", () => {
    const rom = load(file!)!;
    const entry = rom.strings
      .table("game", 0)!
      // No 0x00 in the marker's page and address, so that the text has none
      // (1 MB ROMs start with page 0x00).
      .entries.find(
        (e) =>
          e.maxLength >= 8 &&
          e.address < rom.size - 0x8000 &&
          (e.address & 0xff) != 0 &&
          rom.space.summary().pages[Math.floor(e.address / PAGE)].wpcPage != 0,
      )!;
    const page = Math.floor(entry.address / PAGE);
    const wpcPage = rom.space.summary().pages[page].wpcPage;
    const original = rom.toBytes();
    expect(() => rom.strings.edit(entry, escaped(marker(entry.address, wpcPage)))).toThrow(
      /marker/,
    );
    // Text with WPCE in it is fine.
    rom.strings.edit(entry, "WPCE");
    expect(rom.strings.table("game", 0)!.entries[entry.index].text).toBe("WPCE");
    rom.revert();
    const nonZero = (at: number) => (at & 0xff) != 0 && ((at + 2) & 0xff) != 0;
    const free = rom.space
      .summary()
      .pages.find(
        (p) => p.free > 64 && p.wpcPage != 0 && nonZero(rom.space.free(p.page)[0].start + 8),
      )!;
    const at = rom.space.free(free.page)[0].start + 8;
    expect(() => rom.strings.add(escaped(marker(at, free.wpcPage)), free.page)).toThrow(/marker/);
    expect(() => rom.strings.add("AB" + escaped(marker(at + 2, free.wpcPage)), free.page)).toThrow(
      /marker/,
    );
    expect(rom.toBytes()).toEqual(original);
    expect(rom.isModified).toBe(false);
  });
});
