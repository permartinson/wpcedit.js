import { FIXED_ADDRESS } from "../rom/layout.js";
import type { RomData } from "../rom/RomData.js";
import { findLdx, INSTRUCTION_LENGTH, ldxTarget, Opcode, readString } from "./instructions.js";
import type { FoundString, FoundStringTable } from "./StringTable.js";

const LANGUAGES = 4;
const ANSWERS = 4;
/** The addresses of the texts of a question, and the number of the right answer. */
const QUESTION_LENGTH = 2 * (LANGUAGES + ANSWERS) + 1;
/** The number of questions (2 bytes) and the length of each (1 byte). */
const HEADER_LENGTH = 3;
const MAX_QUESTIONS = 255;
const MAX_STRING_LENGTH = 255;

/**
 * Finds quiz tables (NBA Fastbreak), which the code loads with `LDX #table;
 * JSR`. Each question has the question in 4 languages, the 4 answers (the
 * same in every language) and the number of the right answer.
 *
 * The questions become one table per language, and the answers one table
 * with `language: null` and 4 entries per question, all in the same `list`
 * group. The number of the right answer is left out, since it isn't text.
 */
export function findQuizTables(
  rom: RomData,
  languages: number,
  firstGroup: number,
): FoundStringTable[] {
  if (languages !== LANGUAGES) {
    return [];
  }
  const found: FoundStringTable[] = [];
  const seen = new Set<number>();
  for (const codeAddress of findLdx(rom)) {
    const address = ldxTarget(rom, codeAddress);
    const isCall = rom.byteAt(codeAddress + INSTRUCTION_LENGTH) === Opcode.jsr;
    if (!isCall || address === undefined || seen.has(address)) {
      continue;
    }
    const columns = readQuizTable(rom, address);
    if (columns === undefined) {
      continue;
    }
    const place = { source: "list", group: firstGroup + seen.size, address } as const;
    seen.add(address);
    columns.forEach((entries, column) => {
      const language = column < LANGUAGES ? column : null;
      found.push({ ...place, language, pointerAddress: -1, codeAddress, entries });
    });
  }
  return found;
}

/** The questions in each language, then the answers. Undefined if it isn't a quiz table. */
function readQuizTable(rom: RomData, address: number): FoundString[][] | undefined {
  const count = rom.wordAt(address);
  const end = address + HEADER_LENGTH + count * QUESTION_LENGTH;
  const hasHeader = rom.byteAt(address + 2) === QUESTION_LENGTH;
  if (!hasHeader || count === 0 || count > MAX_QUESTIONS || end > rom.size) {
    return undefined;
  }
  const columns = Array.from({ length: LANGUAGES + 1 }, (): FoundString[] => []);
  for (let question = 0; question < count; question++) {
    for (let text = 0; text < LANGUAGES + ANSWERS; text++) {
      const pointerAddress = address + HEADER_LENGTH + question * QUESTION_LENGTH + 2 * text;
      const string = readQuizText(rom, pointerAddress);
      if (string === undefined) {
        return undefined;
      }
      const answer = text - LANGUAGES;
      const index = answer < 0 ? question : question * ANSWERS + answer;
      columns[Math.min(text, LANGUAGES)].push({ index, ...string, pointerAddress });
    }
  }
  return columns;
}

/**
 * Reads a text in the same page as its pointer. Any byte is allowed, since
 * the Spanish and French texts use bytes below 0x20 for accented letters.
 */
function readQuizText(
  rom: RomData,
  pointerAddress: number,
): Pick<FoundString, "address" | "bytes"> | undefined {
  const { addresses } = rom;
  const wpcAddress = rom.wordAt(pointerAddress);
  const wpcPage = addresses.wpcPage(addresses.pageOf(pointerAddress));
  const address =
    wpcAddress < FIXED_ADDRESS ? addresses.toPosition(wpcAddress, wpcPage) : undefined;
  const bytes = address === undefined ? undefined : readString(rom, address, MAX_STRING_LENGTH);
  return address === undefined || bytes === undefined ? undefined : { address, bytes };
}
