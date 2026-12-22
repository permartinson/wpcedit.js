import { sha1 } from "../rom/Sha1.js";
import type { RomStrings } from "./RomStrings.js";
import type { RomString, StringTable } from "./StringTable.js";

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

export function exportStrings(strings: RomStrings, romData: Uint8Array): StringExport {
  return {
    format: "wpcedit-strings",
    version: STRINGS_FORMAT_VERSION,
    rom: { sha1: sha1(romData), size: romData.length },
    languages: strings.languages,
    tables: strings.tables().map((table) => ({
      source: table.source,
      group: table.group,
      language: table.language,
      address: table.address,
      pointerAddress: table.pointerAddress,
      codeAddress: table.codeAddress,
      entries: table.entries.map((entry) => exportEntry(strings.key(table, entry), entry)),
    })),
  };
}

function exportEntry(key: string, entry: RomString): StringExportEntry {
  const { index, address, text, length, maxLength, sameAs, codeAddress, pointerAddress } = entry;
  return {
    key,
    index,
    address,
    text,
    length,
    maxLength,
    ...(sameAs === undefined ? {} : { sameAs }),
    ...(codeAddress === undefined ? {} : { codeAddress }),
    pointerAddress,
  };
}
