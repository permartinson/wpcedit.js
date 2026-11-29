import type { RomData } from "../stores/ROM.js";
import { WPC } from "../resources/Constants.js";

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
  0x1f, 0x10, 0x4d, 0x2b, null, 0x8e, null, null, 0x20, null, 0x8e, null, null,
  0x85, 0x40, 0x26, null, 0x8e, null, null, 0x84, 0x3f, 0x8d, null,
];

// Opcodes (6809).
const LDX_IMMEDIATE = 0x8e;
const JSR_EXTENDED = 0xbd;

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
  entries: { index: number; address: number; bytes: Uint8Array }[];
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
      if (d[k] == 0x81 && d[k + 2] == 0x22 && d[k + 4] == 0xc6 && d[k + 5] == 0x03 && d[k + 6] == 0x3d) {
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
      entries.push({ index: i, address: start, bytes });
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
      const page = i < this.fixedStart ? Math.floor(i / WPC.PageLength) + this.rom.basePageIndex : WPC.NonpagedBankIndicator;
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

/** The strings of a ROM. */
export class RomStrings {
  private readonly byKey = new Map<string, StringTable>();

  constructor(
    /** The number of languages the game has (0 if no strings were found). */
    public readonly languages: number,
    /** The position of the game's string lookup function in the ROM, or -1. */
    public readonly lookupAddress: number,
    private readonly all: readonly StringTable[]
  ) {
    for (const table of all) {
      this.byKey.set(`${table.source}/${table.group}/${table.language}`, table);
    }
  }

  /** All string tables, in the order the ROM's lists hold them. */
  public tables(): readonly StringTable[] {
    return this.all;
  }

  /** The table for a source, group and language, or null. */
  public table(source: StringSource, group: number, language: number | null = 0): StringTable | null {
    return this.byKey.get(`${source}/${group}/${language}`) ?? null;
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
