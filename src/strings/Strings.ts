import type { RomData } from "../rom/RomData.js";
import { WPC } from "../rom/Constants.js";
import { sha1 } from "../rom/Sha1.js";
import type { RomSpace } from "../space/Space.js";
import { MARKER_LENGTH, isMarker, markerBytes } from "../space/Space.js";

/**
 * Where the game's code finds a string table:
 * - `game`, `menu`, `diag`: the three pointer lists of the game's string
 *   lookup function (Garrett Lee's notes on Indiana Jones L-7, `$A3F0`).
 * - `list`: a pointer list of its own, one table per language, that the code
 *   loads before it calls the game's language function.
 * - `code`: the code loads the address of the text directly.
 */
export type StringSource = "game" | "menu" | "diag" | "list" | "code";

/** One string in a table. All addresses are positions in the ROM file. */
export interface RomString {
  /** The position in the table (0 for strings the code loads directly). */
  readonly index: number;
  /** The position of the first byte of the string in the ROM. */
  readonly address: number;
  /** The bytes of the string, without the 0x00 at the end. */
  readonly bytes: Uint8Array;
  /** The bytes as text. See `escapeText()`. */
  readonly text: string;
  /** The number of bytes, without the 0x00 at the end. */
  readonly length: number;
  /**
   * The number of bytes that fit at the address: the length, plus the 0x00
   * or 0xFF padding up to the next known string or table in the same page.
   * Strings are packed tightly, so it is nearly always the same as length.
   */
  readonly maxLength: number;
  /** The index of an earlier entry in the same table that points to the same string. */
  readonly sameAs?: number;
  /** For `code` strings: the position of the instruction that loads the address. */
  readonly codeAddress?: number;
  /**
   * The position of the 2-byte WPC address that points to this string: in
   * the table (or quiz table), or right after the `LDX` of a `code` string.
   * `rom.strings.move()` changes it.
   */
  readonly pointerAddress: number;
}

/** A string table, as the game's code finds it. */
export interface StringTable {
  readonly source: StringSource;
  /** The number of the group in its pointer list (0 for `code`). */
  readonly group: number;
  /** The language (0 = the first, English), or null when the code doesn't choose one. */
  readonly language: number | null;
  /** The position of the table in the ROM (-1 for `code`, which has no table). */
  readonly address: number;
  /** The position of the 3-byte pointer to the table (-1 when there is none). */
  readonly pointerAddress: number;
  /** The position of the instruction that loads the pointer list (-1 when there is none). */
  readonly codeAddress: number;
  readonly entries: readonly RomString[];
}

/**
 * Writes string bytes as text. Bytes 0x20-0x7E are themselves, except the
 * backslash, which is written `\\`. All other bytes are written `\xNN`
 * (two hex digits). 0x0A is often the start of a layout code, followed by
 * two characters such as `C2`. `unescapeText()` turns the text back into the
 * same bytes.
 */
export function escapeText(bytes: Uint8Array): string {
  let text = "";
  for (const c of bytes) {
    if (c == 0x5c) {
      text += "\\\\";
    } else if (c >= 0x20 && c < 0x7f) {
      text += String.fromCharCode(c);
    } else {
      text += "\\x" + c.toString(16).toUpperCase().padStart(2, "0");
    }
  }
  return text;
}

/** Turns text from `escapeText()` back into bytes. Throws for text it can't read. */
export function unescapeText(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c == 0x5c) {
      const next = text[i + 1];
      if (next == "\\") {
        bytes.push(0x5c);
        i++;
        continue;
      }
      const hex = text.slice(i + 2, i + 4);
      if (next == "x" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 3;
        continue;
      }
      throw new Error(`Unexpected escape at position ${i} in "${text}"`);
    }
    if (c < 0x20 || c >= 0x7f) {
      throw new Error(`Unexpected character at position ${i} in "${text}"`);
    }
    bytes.push(c);
  }
  return new Uint8Array(bytes);
}

// The game's string lookup function (Garrett's $A3F0 in Indiana Jones L-7):
//   TFR X,D; TSTA; BMI +5; LDX #game; BRA; LDX #diag; BITA #$40; BNE;
//   LDX #menu; ANDA #$3F; BSR language
const LOOKUP_SIGNATURE = [
  0x1f,
  0x10,
  0x4d,
  0x2b,
  null,
  0x8e,
  null,
  null,
  0x20,
  null,
  0x8e,
  null,
  null,
  0x85,
  0x40,
  0x26,
  null,
  0x8e,
  null,
  null,
  0x84,
  0x3f,
  0x8d,
  null,
];

// Opcodes (6809).
const LDX_IMMEDIATE = 0x8e;
const JSR_EXTENDED = 0xbd;
const PREFIX_10 = 0x10; // LDY is 10 8E
const LDY_IMMEDIATE = 0x8e; // after the 10 prefix
const LDU_IMMEDIATE = 0xce;
const LDD_IMMEDIATE = 0xcc;

// The game's text buffer in RAM (Garrett's notes on Indiana Jones L-7).
const TEXT_BUFFER = 0x0326;

// Text the code loads directly: at least this many LDX #text; JSR calls in a row ...
const MIN_CALLS_IN_A_ROW = 4;
// ... with at most this many bytes of other code between them.
const MAX_BYTES_BETWEEN_CALLS = 32;

/** The string lookup function and what it tells about the ROM. */
interface Lookup {
  address: number;
  lists: Record<"game" | "menu" | "diag", { wpcAddress: number; codeAddress: number }>;
  languages: number;
  languageFunction: number;
}

/** A table read from the ROM, before the strings get their maxLength. */
interface RawTable {
  address: number;
  page: number;
  entries: { index: number; address: number; bytes: Uint8Array; pointer: number }[];
}

type Draft = Omit<StringTable, "entries"> & { raw: RawTable["entries"]; codeAddresses?: number[] };

/** Finds the string tables in a ROM. */
export class StringFinder {
  private readonly data: Uint8Array;
  private readonly size: number;
  private readonly fixedStart: number;
  private readonly ldxTargets = new Map<number, number>();

  constructor(private readonly rom: RomData) {
    this.data = rom.data;
    this.size = rom.size;
    this.fixedStart = this.size - WPC.NonpagedLength;
  }

  /** Reads all string tables. Returns no tables if the ROM has no lookup function. */
  public find(): { languages: number; lookupAddress: number; tables: StringTable[] } {
    const lookup = this.findLookup();
    if (lookup === null) {
      return { languages: 0, lookupAddress: -1, tables: [] };
    }
    this.indexLdx();
    const drafts: Draft[] = [];
    for (const source of ["game", "menu", "diag"] as const) {
      drafts.push(...this.walkList(source, lookup));
    }
    drafts.push(...this.findLanguageLists(lookup, drafts));
    drafts.push(...this.findQuizTables(lookup, drafts));
    const code = this.findCodeStrings(drafts);
    if (code !== null) {
      drafts.push(code);
    }
    return {
      languages: lookup.languages,
      lookupAddress: lookup.address,
      tables: this.finish(drafts),
    };
  }

  private u16(pos: number) {
    return (this.data[pos] << 8) | this.data[pos + 1];
  }

  /** The ROM position of a WPC address and page, or null. */
  private position(addr: number, page: number): number | null {
    if (addr >= WPC.BaseCodeAddrNonpagedRom && addr <= 0xffff) {
      return this.fixedStart + addr - WPC.BaseCodeAddrNonpagedRom;
    }
    const base = this.rom.basePageIndex;
    if (addr >= WPC.BaseCodeAddrPagedRom && page >= base && page < base + this.rom.totalPages - 2) {
      return (page - base) * WPC.PageLength + addr - WPC.BaseCodeAddrPagedRom;
    }
    return null;
  }

  private findLookup(): Lookup | null {
    const hits = this.findAll(LOOKUP_SIGNATURE, this.fixedStart);
    if (hits.length != 1) {
      return null;
    }
    const pos = hits[0];
    let rel = this.data[pos + 23];
    if (rel > 127) {
      rel -= 256;
    }
    const languageFunction = pos + 24 + rel;
    // The language function: PSHS D; JSR get-language; CMPA #max; BHI; LDB #3; MUL; LEAX B,X
    let languages = 1;
    for (let k = languageFunction; k < languageFunction + 16; k++) {
      const d = this.data;
      if (
        d[k] == 0x81 &&
        d[k + 2] == 0x22 &&
        d[k + 4] == 0xc6 &&
        d[k + 5] == 0x03 &&
        d[k + 6] == 0x3d
      ) {
        languages = d[k + 1] + 1;
        break;
      }
    }
    return {
      address: pos,
      lists: {
        game: { wpcAddress: this.u16(pos + 6), codeAddress: pos + 5 },
        diag: { wpcAddress: this.u16(pos + 11), codeAddress: pos + 10 },
        menu: { wpcAddress: this.u16(pos + 18), codeAddress: pos + 17 },
      },
      languages,
      languageFunction,
    };
  }

  private findAll(pattern: (number | null)[], from = 0): number[] {
    const hits: number[] = [];
    const d = this.data;
    outer: for (let i = from; i <= this.size - pattern.length; i++) {
      for (let j = 0; j < pattern.length; j++) {
        const p = pattern[j];
        if (p !== null && d[i + j] != p) {
          continue outer;
        }
      }
      hits.push(i);
    }
    return hits;
  }

  /** Remembers the first `LDX #address` for every address in the ROM. */
  private indexLdx() {
    const d = this.data;
    for (let i = 0; i < this.size - 2; i++) {
      if (d[i] == LDX_IMMEDIATE) {
        const target = this.u16(i + 1);
        if (!this.ldxTargets.has(target)) {
          this.ldxTargets.set(target, i);
        }
      }
    }
  }

  /**
   * Reads a string table: 2 bytes count, 1 byte entry width (2), then a
   * 2-byte address in the same page for each string. Returns null if it
   * isn't a valid table.
   */
  private readTable(addr: number, page: number): RawTable | null {
    if (addr < WPC.BaseCodeAddrPagedRom || addr >= WPC.BaseCodeAddrNonpagedRom) {
      return null;
    }
    const pos = this.position(addr, page);
    if (pos === null) {
      return null;
    }
    const count = this.u16(pos);
    if (this.data[pos + 2] != 2 || count == 0 || count > 4096) {
      return null;
    }
    const entries: RawTable["entries"] = [];
    let unreadable = 0;
    for (let i = 0; i < count; i++) {
      const stringAddr = this.u16(pos + 3 + 2 * i);
      if (stringAddr < WPC.BaseCodeAddrPagedRom || stringAddr >= WPC.BaseCodeAddrNonpagedRom) {
        return null;
      }
      const start = this.position(stringAddr, page)!;
      let end = start;
      while (end < this.size && this.data[end] != 0 && end - start < 256) {
        end++;
      }
      if (this.data[end] != 0) {
        return null;
      }
      const bytes = this.data.subarray(start, end);
      if (bytes.some((c) => c < 0x0a || (c > 0x0a && c < 0x20))) {
        unreadable++;
      }
      entries.push({ index: i, address: start, bytes, pointer: pos + 3 + 2 * i });
    }
    // Nearly every string must be readable text.
    if (unreadable > count / 4) {
      return null;
    }
    return { address: pos, page, entries };
  }

  /**
   * Goes through a pointer list: one 3-byte pointer per language and group.
   * The game list holds several groups after each other (game, solenoid
   * test, switches, adjustments, audits ...). A group is only taken if all
   * its tables are valid and the code loads the group's place in the list
   * (`LDX #pointer`); the list ends at the first group that isn't.
   */
  private walkList(source: "game" | "menu" | "diag", lookup: Lookup): Draft[] {
    const { wpcAddress, codeAddress } = lookup.lists[source];
    const listPos = this.position(wpcAddress, WPC.NonpagedBankIndicator);
    if (listPos === null) {
      return [];
    }
    const languages = lookup.languages;
    const maxGroups = source == "game" ? 256 : 1;
    const drafts: Draft[] = [];
    for (let group = 0; group < maxGroups; group++) {
      const groupAddr = wpcAddress + 3 * languages * group;
      const loadedAt = group == 0 ? codeAddress : this.ldxTargets.get(groupAddr);
      if (loadedAt === undefined || groupAddr > 0xffff) {
        break;
      }
      const tables: Draft[] = [];
      for (let language = 0; language < languages; language++) {
        const pointerAddress = listPos + 3 * (languages * group + language);
        const table = this.readTable(this.u16(pointerAddress), this.data[pointerAddress + 2]);
        if (table === null) {
          break;
        }
        tables.push({
          source,
          group,
          language,
          address: table.address,
          pointerAddress,
          codeAddress: loadedAt,
          raw: table.entries,
        });
      }
      if (tables.length != languages) {
        break;
      }
      drafts.push(...tables);
    }
    return drafts;
  }

  /**
   * Finds pointer lists of their own: the code loads the list
   * (`LDX #list`) and calls the game's language function (`JSR language`),
   * which moves X to the pointer for the current language, like the lookup
   * function does. Medieval Madness, Attack from Mars and Monster Bash keep
   * their instruction texts like this.
   */
  private findLanguageLists(lookup: Lookup, known: Draft[]): Draft[] {
    const d = this.data;
    const fn = lookup.languageFunction - this.fixedStart + WPC.BaseCodeAddrNonpagedRom;
    const knownPointers = new Set(known.map((t) => t.pointerAddress));
    const drafts: Draft[] = [];
    for (let i = 0; i < this.size - 5; i++) {
      if (d[i] != LDX_IMMEDIATE || d[i + 3] != JSR_EXTENDED || this.u16(i + 4) != fn) {
        continue;
      }
      const listAddr = this.u16(i + 1);
      // A list in a banked page is in the same page as the code that loads it.
      const page =
        i < this.fixedStart
          ? Math.floor(i / WPC.PageLength) + this.rom.basePageIndex
          : WPC.NonpagedBankIndicator;
      const listPos = this.position(listAddr, page);
      if (listPos === null || knownPointers.has(listPos)) {
        continue;
      }
      const tables: Draft[] = [];
      for (let language = 0; language < lookup.languages; language++) {
        const pointerAddress = listPos + 3 * language;
        const table = this.readTable(this.u16(pointerAddress), d[pointerAddress + 2]);
        if (table === null) {
          break;
        }
        tables.push({
          source: "list",
          group: 0,
          language,
          address: table.address,
          pointerAddress,
          codeAddress: i,
          raw: table.entries,
        });
      }
      if (tables.length != lookup.languages) {
        continue;
      }
      const group = new Set(drafts.map((t) => t.group)).size;
      for (const table of tables) {
        knownPointers.add(table.pointerAddress);
        drafts.push({ ...table, group });
      }
    }
    return drafts;
  }

  /**
   * Finds quiz tables (NBA Fastbreak): the code loads the table
   * (`LDX #table; JSR`), which has the usual header (2 bytes count, 1 byte
   * entry width) but 17 bytes per question: the question in each of the 4
   * languages, the 4 answers (the same in every language) and the number of
   * the right answer. The questions become one table per language and the
   * answers one table with `language: null`, 4 entries per question, all in
   * the same `list` group. The number of the right answer is left out,
   * since it isn't text.
   */
  private findQuizTables(lookup: Lookup, known: Draft[]): Draft[] {
    const d = this.data;
    const languages = 4;
    const width = 2 * (languages + 4) + 1;
    if (lookup.languages != languages) {
      return [];
    }
    let group = new Set(known.filter((t) => t.source == "list").map((t) => t.group)).size;
    const drafts: Draft[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < this.size - 5; i++) {
      if (d[i] != LDX_IMMEDIATE || d[i + 3] != JSR_EXTENDED) {
        continue;
      }
      const page =
        i < this.fixedStart
          ? Math.floor(i / WPC.PageLength) + this.rom.basePageIndex
          : WPC.NonpagedBankIndicator;
      const pos = this.position(this.u16(i + 1), page);
      if (pos === null || seen.has(pos) || d[pos + 2] != width) {
        continue;
      }
      const count = this.u16(pos);
      if (count == 0 || count > 255 || pos + 3 + count * width > this.size) {
        continue;
      }
      // Every pointer must lead to a string in the same page.
      const columns: RawTable["entries"][] = Array.from({ length: languages + 1 }, () => []);
      let valid = true;
      for (let q = 0; q < count && valid; q++) {
        for (let k = 0; k < languages + 4 && valid; k++) {
          const addr = this.u16(pos + 3 + q * width + 2 * k);
          const start = addr < WPC.BaseCodeAddrNonpagedRom ? this.position(addr, page) : null;
          const end = start === null ? -1 : this.readableEnd(start);
          if (start === null || end < 0) {
            valid = false;
            break;
          }
          const entry = {
            address: start,
            bytes: d.subarray(start, end),
            pointer: pos + 3 + q * width + 2 * k,
          };
          if (k < languages) {
            columns[k].push({ index: q, ...entry });
          } else {
            columns[languages].push({ index: q * 4 + k - languages, ...entry });
          }
        }
      }
      if (!valid) {
        continue;
      }
      seen.add(pos);
      columns.forEach((raw, k) =>
        drafts.push({
          source: "list",
          group,
          language: k < languages ? k : null,
          address: pos,
          pointerAddress: -1,
          codeAddress: i,
          raw,
        }),
      );
      group++;
    }
    return drafts;
  }

  /**
   * The end of a zero-terminated string of at most 255 bytes, or -1. Any
   * byte is allowed, since the Spanish and French texts use bytes below
   * 0x20 for accented letters.
   */
  private readableEnd(pos: number): number {
    const d = this.data;
    let end = pos;
    while (end < this.size && d[end] != 0) {
      if (end - pos >= 255) {
        return -1;
      }
      end++;
    }
    return end < this.size ? end : -1;
  }

  /**
   * The end of a text that the code loads at `pos`, or -1 if it isn't one:
   * zero-terminated, at most 255 bytes, not starting in the middle of
   * another text, and only characters the display shows (0x20-0x5F:
   * capitals, digits and punctuation). The last rule leaves out the
   * developers' debug texts (lower case, line feeds), which some ROMs print
   * with the same kind of code. With `letters`, the text must also have at
   * least that many capital letters.
   */
  private textEnd(pos: number, letters = 0): number {
    const d = this.data;
    const isDisplayText = (c: number) => c >= 0x20 && c < 0x60;
    if (pos <= 0 || (d[pos - 1] >= 0x20 && d[pos - 1] < 0x7f) || d[pos] == 0) {
      return -1;
    }
    let end = pos;
    let capitals = 0;
    while (end < this.size && d[end] != 0) {
      if (!isDisplayText(d[end]) || end - pos >= 255) {
        return -1;
      }
      if (d[end] >= 0x41 && d[end] <= 0x5a) {
        capitals++;
      }
      end++;
    }
    return end < this.size && capitals >= letters ? end : -1;
  }

  /**
   * Finds text that the code loads directly, without a table. Two patterns
   * are used, each checked against 40 ROMs without false hits:
   * - `LDX #text; LDY #$0326`: the text is copied to the game's text buffer.
   * - At least 4 calls in a row of `LDX #text; JSR function` (with an
   *   optional `LDY`, `LDU` or `LDD #value` before the JSR), at most 32
   *   bytes apart, where each text has at least 2 capital letters: the
   *   credits of many games.
   * Each pattern gives exactly the string the instruction points to.
   */
  private findCodeStrings(known: Draft[]): Draft | null {
    const d = this.data;
    const inTables = new Set<number>();
    for (const table of known) {
      for (const entry of table.raw) {
        inTables.add(entry.address);
      }
    }
    const found = new Map<number, { end: number; codeAddress: number }>();
    const take = (codeAddress: number, pos: number, end: number) => {
      if (!inTables.has(pos) && !found.has(pos)) {
        found.set(pos, { end, codeAddress });
      }
    };
    // The text an LDX #address at i points to: in the fixed area, or in the
    // same banked page as the code.
    const target = (i: number) => {
      const addr = this.u16(i + 1);
      const page =
        i < this.fixedStart ? Math.floor(i / WPC.PageLength) + this.rom.basePageIndex : -1;
      const pos = this.position(addr, page);
      return pos === null ? -1 : pos;
    };
    let run: { i: number; next: number; pos: number; end: number }[] = [];
    const endRun = () => {
      if (run.length >= MIN_CALLS_IN_A_ROW) {
        for (const call of run) {
          take(call.i, call.pos, call.end);
        }
      }
      run = [];
    };
    for (let i = 0; i < this.size - 10; i++) {
      if (d[i] != LDX_IMMEDIATE) {
        continue;
      }
      const pos = target(i);
      if (pos < 0) {
        continue;
      }
      let j = i + 3;
      if (d[j] == PREFIX_10 && d[j + 1] == LDY_IMMEDIATE) {
        const end = this.u16(j + 2) == TEXT_BUFFER ? this.textEnd(pos) : -1;
        if (end >= 0) {
          take(i, pos, end);
        }
        j += 4;
      } else if (d[j] == LDU_IMMEDIATE || d[j] == LDD_IMMEDIATE) {
        j += 3;
      }
      const end = this.textEnd(pos, 2);
      if (d[j] != JSR_EXTENDED || end < 0) {
        continue;
      }
      const last = run[run.length - 1];
      if (
        last &&
        (i - last.next > MAX_BYTES_BETWEEN_CALLS ||
          Math.floor(i / WPC.PageLength) != Math.floor(last.i / WPC.PageLength))
      ) {
        endRun();
      }
      run.push({ i, next: j + 3, pos, end });
    }
    endRun();
    if (found.size == 0) {
      return null;
    }
    const raw = [...found.entries()].sort((a, b) => a[0] - b[0]);
    return {
      source: "code",
      group: 0,
      language: null,
      address: -1,
      pointerAddress: -1,
      codeAddress: -1,
      raw: raw.map(([pos, { end, codeAddress }], index) => ({
        index,
        address: pos,
        bytes: d.subarray(pos, end),
        pointer: codeAddress + 1,
      })),
      codeAddresses: raw.map(([, { codeAddress }]) => codeAddress),
    };
  }

  /** Gives every string its maxLength and sameAs. */
  private finish(drafts: Draft[]): StringTable[] {
    const starts = new Set<number>();
    for (const draft of drafts) {
      if (draft.address >= 0) {
        starts.add(draft.address);
      }
      for (const entry of draft.raw) {
        starts.add(entry.address);
      }
    }
    const sorted = [...starts].sort((a, b) => a - b);
    const next = new Map<number, number>();
    for (let i = 0; i < sorted.length - 1; i++) {
      next.set(sorted[i], sorted[i + 1]);
    }
    return drafts.map(({ raw, codeAddresses, ...table }) => {
      const seen = new Map<number, number>();
      const entries = raw.map((entry, i): RomString => {
        const sameAs = seen.get(entry.address);
        if (sameAs === undefined) {
          seen.set(entry.address, entry.index);
        }
        return {
          index: entry.index,
          address: entry.address,
          bytes: entry.bytes,
          text: escapeText(entry.bytes),
          length: entry.bytes.length,
          maxLength: this.maxLength(entry.address, entry.bytes.length, next.get(entry.address)),
          ...(sameAs !== undefined ? { sameAs } : {}),
          ...(codeAddresses ? { codeAddress: codeAddresses[i] } : {}),
          pointerAddress: entry.pointer,
        };
      });
      return { ...table, entries };
    });
  }

  private maxLength(address: number, length: number, next: number | undefined) {
    if (
      next === undefined ||
      next - address > 256 ||
      Math.floor(next / WPC.PageLength) != Math.floor(address / WPC.PageLength)
    ) {
      return length;
    }
    for (let i = address + length + 1; i < next; i++) {
      if (this.data[i] != 0x00 && this.data[i] != 0xff) {
        return length;
      }
    }
    return next - address - 1;
  }
}

const hex = (value: number) => "0x" + value.toString(16).toUpperCase();

/** The version of the JSON format of `RomStrings.toJSON()`. */
export const STRINGS_FORMAT_VERSION = 1;

/** One string in the JSON export. See `RomStrings.toJSON()`. */
export interface StringExportEntry {
  /** Stays the same for the same string in the same ROM: see `RomStrings.key()`. */
  key: string;
  index: number;
  address: number;
  text: string;
  length: number;
  maxLength: number;
  sameAs?: number;
  codeAddress?: number;
  pointerAddress: number;
}

/** The JSON export of the strings of a ROM. */
export interface StringExport {
  format: "wpcedit-strings";
  version: number;
  rom: { sha1: string; size: number };
  languages: number;
  tables: (Omit<StringTable, "entries"> & { entries: StringExportEntry[] })[];
}

/** A string and the table it is in. See `RomStrings.usages()`. */
export interface StringUsage {
  readonly table: StringTable;
  readonly entry: RomString;
}

/** Bytes to write at a ROM position. */
export interface RomWrite {
  readonly address: number;
  readonly bytes: Uint8Array;
}

/**
 * Writes bytes into the ROM data and reads the strings again. Throws, and
 * changes nothing, if a string table would get fewer strings or disappear.
 */
export type RomWriter = (writes: readonly RomWrite[]) => void;

/** The strings of a ROM. */
export class RomStrings {
  private byKey = new Map<string, StringTable>();
  private byAddress = new Map<number, StringUsage[]>();
  private byPointer = new Map<number, StringUsage>();
  // Every place where a known string has started since the ROM was loaded.
  private readonly starts = new Set<number>();
  private _languages: number;
  private _lookupAddress: number;
  private all: readonly StringTable[];
  private data: Uint8Array;

  constructor(
    languages: number,
    lookupAddress: number,
    tables: readonly StringTable[],
    data: Uint8Array = new Uint8Array(0),
    private readonly writer: RomWriter | null = null,
    private readonly space: RomSpace | null = null,
  ) {
    this._languages = languages;
    this._lookupAddress = lookupAddress;
    this.all = tables;
    this.data = data;
    this.index();
  }

  /** The number of languages the game has (0 if no strings were found). */
  public get languages(): number {
    return this._languages;
  }

  /** The position of the game's string lookup function in the ROM, or -1. */
  public get lookupAddress(): number {
    return this._lookupAddress;
  }

  /**
   * Replaces the tables after the ROM data has changed. Used by `Rom`; the
   * `rom.strings` object stays the same, so that it always shows the ROM as
   * it is now.
   * @internal
   */
  public reset(
    languages: number,
    lookupAddress: number,
    tables: readonly StringTable[],
    data: Uint8Array,
  ) {
    this._languages = languages;
    this._lookupAddress = lookupAddress;
    this.all = tables;
    this.data = data;
    this.index();
  }

  private index() {
    this.byKey = new Map();
    this.byAddress = new Map();
    this.byPointer = new Map();
    for (const table of this.all) {
      this.byKey.set(`${table.source}/${table.group}/${table.language}`, table);
      for (const entry of table.entries) {
        const usage = { table, entry };
        const list = this.byAddress.get(entry.address);
        if (list) {
          list.push(usage);
        } else {
          this.byAddress.set(entry.address, [usage]);
        }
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
    const address = typeof entry == "number" ? entry : entry.address;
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
    const current = this.byAddress.get(entry.address)?.[0]?.entry;
    if (current === undefined) {
      throw new Error(`No known string starts at ${hex(entry.address)}.`);
    }
    const bytes = typeof text == "string" ? unescapeText(text) : text;
    if (bytes.includes(0)) {
      throw new Error("The text can't have a 0x00 in it: that is where a string ends.");
    }
    if (bytes.length > current.maxLength) {
      throw new Error(
        `The text is ${bytes.length} bytes, but only ${current.maxLength} fit at ${hex(entry.address)}.`,
      );
    }
    this.refuseMarker(bytes, entry.address);
    const room = new Uint8Array(current.maxLength + 1);
    room.set(bytes);
    this.write([{ address: entry.address, bytes: room }]);
    return this.usages(entry.address);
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
   * Returns the string as
   * it is after the change. Throws, and changes nothing, if the place isn't
   * allowed or the library would stop finding a string.
   */
  public move(entry: RomString, address: number): StringUsage {
    const current = this.byPointer.get(entry.pointerAddress);
    if (current === undefined) {
      throw new Error(`No known string has its pointer at ${hex(entry.pointerAddress)}.`);
    }
    const d = this.data;
    const fixedStart = d.length - WPC.NonpagedLength;
    const from = current.entry.address;
    if (!Number.isInteger(address) || address < 0 || address >= d.length) {
      throw new Error(`${address} is not a position in the ROM.`);
    }
    const sameArea =
      from >= fixedStart
        ? address >= fixedStart
        : address < fixedStart &&
          Math.floor(address / WPC.PageLength) == Math.floor(from / WPC.PageLength);
    if (!sameArea) {
      throw new Error(`${hex(address)} is not in the same page as the string at ${hex(from)}.`);
    }
    const end = d.subarray(address, address + 256).indexOf(0);
    // A string that add() wrote first in a page comes right after the marker.
    const known =
      this.starts.has(address) ||
      (address < fixedStart &&
        this.space?.marker(Math.floor(address / WPC.PageLength)) === address - MARKER_LENGTH);
    if (end < 0 || (!known && address > 0 && d[address - 1] != 0x00 && d[address - 1] != 0xff)) {
      throw new Error(`${hex(address)} is not the start of a zero-terminated string.`);
    }
    const wpc =
      address >= fixedStart
        ? WPC.BaseCodeAddrNonpagedRom + address - fixedStart
        : WPC.BaseCodeAddrPagedRom + (address % WPC.PageLength);
    this.write([{ address: entry.pointerAddress, bytes: new Uint8Array([wpc >> 8, wpc & 0xff]) }]);
    return this.byPointer.get(entry.pointerAddress)!;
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
    if (this.space === null) {
      throw new Error("These strings can't be changed.");
    }
    const bytes = typeof text == "string" ? unescapeText(text) : text;
    if (bytes.includes(0)) {
      throw new Error("The text can't have a 0x00 in it: that is where a string ends.");
    }
    if (bytes.length > 255) {
      throw new Error(`The text is ${bytes.length} bytes, but a string can be at most 255.`);
    }
    const marked = this.space.marker(page) >= 0;
    const length = bytes.length + 1 + (marked ? 0 : MARKER_LENGTH);
    const start = this.space.find(length, page);
    if (start < 0) {
      throw new Error(`There is no free space for ${length} bytes in page ${page}.`);
    }
    const address = marked ? start : start + MARKER_LENGTH;
    this.refuseMarker(bytes, address);
    const room = new Uint8Array(length);
    if (!marked) {
      room.set(markerBytes(start, this.space.wpcPage(page)));
    }
    room.set(bytes, address - start);
    this.write([{ address: start, bytes: room }]);
    this.space.reserve(start, start + room.length);
    return address;
  }

  /**
   * Throws if text written at `address` would hold a marker for its own
   * place, which the library would take as the start of the area that
   * WPCEdit has written in. Text with `WPCE` in it is fine otherwise.
   */
  private refuseMarker(bytes: Uint8Array, address: number) {
    if (address >= this.data.length - WPC.NonpagedLength) {
      return;
    }
    const wpcPage = this.space?.wpcPage(Math.floor(address / WPC.PageLength));
    for (let i = 0; wpcPage !== undefined && i + MARKER_LENGTH <= bytes.length; i++) {
      if (isMarker(bytes, i, address + i, wpcPage)) {
        throw new Error(
          "The text can't be a WPCEdit marker (WPCE and its own address): see rom.strings.add().",
        );
      }
    }
  }

  private write(writes: readonly RomWrite[]) {
    if (this.writer === null) {
      throw new Error("These strings can't be changed.");
    }
    this.writer(writes);
  }

  /** All string tables, in the order the ROM's lists hold them. */
  public tables(): readonly StringTable[] {
    return this.all;
  }

  /** The table for a source, group and language, or null. */
  public table(
    source: StringSource,
    group: number,
    language: number | null = 0,
  ): StringTable | null {
    return this.byKey.get(`${source}/${group}/${language}`) ?? null;
  }

  /**
   * A key for a string that stays the same as long as the ROM is the same:
   * `source/group/language/index` (language `-` when there is none), and
   * `code/0x<address>` for text the code loads directly, which has no
   * number of its own.
   */
  public key(table: StringTable, entry: RomString): string {
    if (table.source == "code") {
      return `code/0x${entry.address.toString(16)}`;
    }
    return `${table.source}/${table.group}/${table.language ?? "-"}/${entry.index}`;
  }

  /**
   * All strings as a plain object for JSON (`JSON.stringify(rom.strings)`).
   * The format is made so that a changed file can be read in again later:
   * it has a format version, the SHA-1 of the ROM and a stable key per
   * string, and the text is escaped so that it turns back into the same
   * bytes (`unescapeText()`). Positions are ROM positions, as numbers.
   */
  public toJSON(): StringExport {
    return {
      format: "wpcedit-strings",
      version: STRINGS_FORMAT_VERSION,
      rom: { sha1: sha1(this.data), size: this.data.length },
      languages: this.languages,
      tables: this.all.map((table) => ({
        source: table.source,
        group: table.group,
        language: table.language,
        address: table.address,
        pointerAddress: table.pointerAddress,
        codeAddress: table.codeAddress,
        entries: table.entries.map((entry) => ({
          key: this.key(table, entry),
          index: entry.index,
          address: entry.address,
          text: entry.text,
          length: entry.length,
          maxLength: entry.maxLength,
          ...(entry.sameAs !== undefined ? { sameAs: entry.sameAs } : {}),
          ...(entry.codeAddress !== undefined ? { codeAddress: entry.codeAddress } : {}),
          pointerAddress: entry.pointerAddress,
        })),
      })),
    };
  }

  /**
   * The string with the game's own string number, the way its lookup
   * function finds it: 0x0000-0x7FFF in the first group of the game list,
   * 0x8000-0xBFFF in the menu list and 0xC000-0xFFFF in the diagnostics
   * list. If the game has only one language, that is the one returned.
   * Returns null if there is no such string.
   */
  public get(id: number, language = 0): RomString | null {
    if (this.languages == 1) {
      language = 0;
    }
    const source = id < 0x8000 ? "game" : id < 0xc000 ? "menu" : "diag";
    const index = id < 0x8000 ? id : id & 0x3fff;
    return this.table(source, 0, language)?.entries[index] ?? null;
  }
}
