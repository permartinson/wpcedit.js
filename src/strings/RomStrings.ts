import { hex } from "../rom/hex.js";
import type { RomData, RomWrite } from "../rom/RomData.js";
import { isMarker, MARKER_LENGTH, markerBytes } from "../space/Space.js";
import type { RomSpace } from "../space/Space.js";
import { exportStrings } from "./exportStrings.js";
import type { StringExport } from "./exportStrings.js";
import type { FoundStrings } from "./findStrings.js";
import { readString } from "./instructions.js";
import type { RomString, StringSource, StringTable } from "./StringTable.js";
import { unescapeText } from "./text.js";

/** A string and the table it is in. See `RomStrings.usages()`. */
export interface StringUsage {
  readonly table: StringTable;
  readonly entry: RomString;
}

/** What the strings need from the `Rom`. */
export interface StringHost {
  readonly rom: RomData;
  readonly space: RomSpace;
  /**
   * Writes bytes into the ROM data and reads the strings again. Throws, and
   * changes nothing, if a string table would get fewer strings or disappear.
   */
  write(writes: readonly RomWrite[]): void;
}

const MAX_LENGTH = 255;

/** The strings of a ROM. */
export class RomStrings {
  private found: FoundStrings = { languages: 0, lookupAddress: -1, tables: [] };
  private readonly byKey = new Map<string, StringTable>();
  private readonly byAddress = new Map<number, StringUsage[]>();
  private readonly byPointer = new Map<number, StringUsage>();
  /** Every place where a known string has started since the ROM was loaded. */
  private readonly starts = new Set<number>();

  constructor(private readonly host: StringHost) {}

  /** The number of languages the game has (0 if no strings were found). */
  public get languages(): number {
    return this.found.languages;
  }

  /** The position of the game's string lookup function in the ROM, or -1. */
  public get lookupAddress(): number {
    return this.found.lookupAddress;
  }

  /**
   * Replaces the tables after the ROM data has changed. Used by `Rom`; the
   * `rom.strings` object stays the same, so that it always shows the ROM as
   * it is now.
   * @internal
   */
  public reset(found: FoundStrings) {
    this.found = found;
    this.byKey.clear();
    this.byAddress.clear();
    this.byPointer.clear();
    for (const table of found.tables) {
      this.byKey.set(tableKey(table.source, table.group, table.language), table);
      for (const entry of table.entries) {
        const usage = { table, entry };
        this.byAddress.set(entry.address, [...this.usages(entry), usage]);
        this.byPointer.set(entry.pointerAddress, usage);
        this.starts.add(entry.address);
      }
    }
  }

  /**
   * All strings, in all tables, languages and sources, that point to the
   * same place in the ROM as `entry` (or as the ROM position `address`),
   * including the string itself. An `edit()` of the string changes all of
   * them. Empty if no string starts there.
   */
  public usages(entry: RomString | number): StringUsage[] {
    const address = typeof entry === "number" ? entry : entry.address;
    return [...(this.byAddress.get(address) ?? [])];
  }

  /**
   * Writes new text over a string, at the place where it is now: the bytes,
   * a 0x00 at the end, and 0x00 in the rest of the room (`maxLength`). The
   * text is escaped as in `escapeText()`, or given as bytes. Every string
   * that points to the same place changes with it (see `usages()`), and
   * they are returned, as they are after the change. Throws, and changes
   * nothing, if the text is longer than `maxLength`, has a 0x00 in it, or
   * would make the library stop finding a string (for example a `code`
   * string with lower case letters, which isn't display text).
   */
  public edit(entry: RomString, text: string | Uint8Array): StringUsage[] {
    const { address } = entry;
    const [current] = this.usages(address);
    if (current === undefined) {
      throw new Error(`No known string starts at ${hex(address)}.`);
    }
    const bytes = stringBytes(text);
    const { maxLength } = current.entry;
    if (bytes.length > maxLength) {
      throw new Error(
        `The text is ${bytes.length} bytes, but only ${maxLength} fit at ${hex(address)}.`,
      );
    }
    this.refuseMarker(bytes, address);
    const room = new Uint8Array(maxLength + 1);
    room.set(bytes);
    this.host.write([{ address, bytes: room }]);
    return this.usages(address);
  }

  /**
   * Points one string to another place in the ROM, by changing its pointer
   * (`pointerAddress`). The bytes of the strings are not changed, and other
   * strings that pointed to the same place still do. `address` must be in
   * the same page as the string is now (anywhere in the fixed area for a
   * string there) and be the start of a zero-terminated string: a string
   * the library has known since the ROM was loaded (also one that nothing
   * points to any more), or text right after a 0x00 or 0xFF byte or right
   * after the marker of `add()`, such as a string written by `add()`.
   * Returns the string as it is after the change. Throws, and changes
   * nothing, if the place isn't allowed or the library would stop finding a
   * string.
   */
  public move(entry: RomString, address: number): StringUsage {
    const { rom } = this.host;
    const { pointerAddress } = entry;
    const current = this.requirePointer(pointerAddress);
    const from = current.entry.address;
    if (!Number.isInteger(address) || address < 0 || address >= rom.size) {
      throw new Error(`${address} is not a position in the ROM.`);
    }
    if (!rom.addresses.inSameArea(address, from)) {
      throw new Error(`${hex(address)} is not in the same page as the string at ${hex(from)}.`);
    }
    if (!this.isStringStart(address)) {
      throw new Error(`${hex(address)} is not the start of a zero-terminated string.`);
    }
    const pointer = rom.addresses.toPointer(address).address;
    const bytes = new Uint8Array([pointer >> 8, pointer & 0xff]);
    this.host.write([{ address: pointerAddress, bytes }]);
    return this.requirePointer(pointerAddress);
  }

  private requirePointer(pointerAddress: number): StringUsage {
    const usage = this.byPointer.get(pointerAddress);
    if (usage === undefined) {
      throw new Error(`No known string has its pointer at ${hex(pointerAddress)}.`);
    }
    return usage;
  }

  private isStringStart(address: number): boolean {
    const { rom, space } = this.host;
    if (readString(rom, address, MAX_LENGTH) === undefined) {
      return false;
    }
    const byteBefore = rom.data[address - 1];
    return (
      this.starts.has(address) ||
      address === 0 ||
      byteBefore === 0x00 ||
      byteBefore === 0xff ||
      // The first string that add() writes in a page comes right after the marker.
      space.marker(rom.addresses.pageOf(address)) === address - MARKER_LENGTH
    );
  }

  /**
   * Writes a new string (the text and a 0x00) in free space in a page (a
   * ROM position divided by 0x4000), as `rom.space` shows it, and returns
   * its ROM position. Nothing points to it until `move()` points a string
   * there, so it doesn't show in `tables()` until then, but `rom.space`
   * counts it as used. A string must be in the same page as the table that
   * points to it: use the page of the string you will move.
   *
   * The first time `add()` writes in a page, it first writes an 8-byte
   * marker (see `MARKER_TAG`), so that the area is known as written by
   * WPCEdit also when the saved ROM is loaded again. `rom.space` shows the
   * marker and the strings after it as `added`.
   *
   * Throws, and changes nothing, if the text has a 0x00 in it, is longer
   * than 255 bytes, would be a marker, or there is no room for it in the
   * page.
   */
  public add(text: string | Uint8Array, page: number): number {
    const { space } = this.host;
    const bytes = stringBytes(text);
    if (bytes.length > MAX_LENGTH) {
      throw new Error(
        `The text is ${bytes.length} bytes, but a string can be at most ${MAX_LENGTH}.`,
      );
    }
    const isMarked = space.marker(page) >= 0;
    const length = bytes.length + 1 + (isMarked ? 0 : MARKER_LENGTH);
    const start = space.find(length, page);
    if (start < 0) {
      throw new Error(`There is no free space for ${length} bytes in page ${page}.`);
    }
    const marker = isMarked ? [] : markerBytes(start, space.wpcPage(page));
    const address = start + marker.length;
    this.refuseMarker(bytes, address);
    this.host.write([{ address: start, bytes: new Uint8Array([...marker, ...bytes, 0x00]) }]);
    space.reserve(start, start + length);
    return address;
  }

  /**
   * Throws if text written at `address` would hold a marker for its own
   * place, which the library would take as the start of the area that
   * WPCEdit has written in. Text with `WPCE` in it is fine otherwise.
   */
  private refuseMarker(bytes: Uint8Array, address: number) {
    const { addresses } = this.host.rom;
    if (addresses.isFixed(address)) {
      return;
    }
    const wpcPage = addresses.wpcPage(addresses.pageOf(address));
    if (bytes.some((_, i) => isMarker(bytes, i, address + i, wpcPage))) {
      throw new Error(
        "The text can't be a WPCEdit marker (WPCE and its own address): see rom.strings.add().",
      );
    }
  }

  /** All string tables, in the order the ROM's lists hold them. */
  public tables(): readonly StringTable[] {
    return this.found.tables;
  }

  /** The table for a source, group and language, or null. */
  public table(
    source: StringSource,
    group: number,
    language: number | null = 0,
  ): StringTable | null {
    return this.byKey.get(tableKey(source, group, language)) ?? null;
  }

  /**
   * A key for a string that stays the same as long as the ROM is the same:
   * `source/group/language/index` (language `-` when there is none), and
   * `code/0x<address>` for text the code loads directly, which has no
   * number of its own.
   */
  public key(table: StringTable, entry: RomString): string {
    return table.source === "code"
      ? `code/0x${entry.address.toString(16)}`
      : `${tableKey(table.source, table.group, table.language)}/${entry.index}`;
  }

  /**
   * All strings as a plain object for JSON (`JSON.stringify(rom.strings)`).
   * The format is made so that a changed file can be read in again later:
   * it has a format version, the SHA-1 of the ROM and a stable key per
   * string, and the text is escaped so that it turns back into the same
   * bytes (`unescapeText()`). Positions are ROM positions, as numbers.
   */
  public toJSON(): StringExport {
    return exportStrings(this, this.host.rom.data);
  }

  /**
   * The string with the game's own string number, the way its lookup
   * function finds it: 0x0000-0x7FFF in the first group of the game list,
   * 0x8000-0xBFFF in the menu list and 0xC000-0xFFFF in the diagnostics
   * list. If the game has only one language, that is the one returned.
   * Returns null if there is no such string.
   */
  public get(id: number, language = 0): RomString | null {
    const source = id < 0x8000 ? "game" : id < 0xc000 ? "menu" : "diag";
    const index = source === "game" ? id : id & 0x3fff;
    const table = this.table(source, 0, this.languages === 1 ? 0 : language);
    return table?.entries[index] ?? null;
  }
}

function tableKey(source: StringSource, group: number, language: number | null): string {
  return `${source}/${group}/${language ?? "-"}`;
}

/** The bytes of a new string. Throws if the text can't be one. */
function stringBytes(text: string | Uint8Array): Uint8Array {
  const bytes = typeof text === "string" ? unescapeText(text) : text;
  if (bytes.includes(0)) {
    throw new Error("The text can't have a 0x00 in it: that is where a string ends.");
  }
  return bytes;
}
