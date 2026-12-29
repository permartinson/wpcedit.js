import type { RomData } from "../rom/RomData.js";
import { findLdx, INSTRUCTION_LENGTH, ldxTarget, Opcode, readString } from "./instructions.js";
import type { FoundStringTable } from "./StringTable.js";

/** The game's text buffer in RAM (Garrett Lee's notes on Indiana Jones L-7). */
const TEXT_BUFFER = 0x0326;
const MAX_LENGTH = 255;
const MIN_CALLS_IN_A_ROW = 4;
const MAX_BYTES_BETWEEN_CALLS = 32;
const MIN_CAPITALS_IN_CALLS = 2;

/** An instruction that loads the address of a text, and what the code does next. */
interface TextLoad {
  readonly codeAddress: number;
  readonly address: number;
  readonly bytes: Uint8Array;
  /** True if the text is copied to the game's text buffer. */
  readonly isCopied: boolean;
  /** The position after the call that gets the text, or undefined if there is no call. */
  readonly afterCall: number | undefined;
}

/**
 * Finds text that the code loads directly, without a table. Two patterns
 * are used, each checked against 40 ROMs without false hits:
 * - `LDX #text; LDY #$0326`: the text is copied to the game's text buffer.
 * - At least 4 calls in a row of `LDX #text; JSR function` (with an
 *   optional `LDY`, `LDU` or `LDD #value` before the JSR), at most 32
 *   bytes apart, where each text has at least 2 capital letters: the
 *   credits of many games.
 */
export function findCodeStrings(
  rom: RomData,
  known: readonly FoundStringTable[],
): FoundStringTable | undefined {
  const inTables = new Set(known.flatMap(({ entries }) => entries.map(({ address }) => address)));
  const found = new Set<TextLoad>();
  const take = (load: TextLoad) => {
    if (!inTables.has(load.address)) {
      found.add(load);
    }
  };
  let calls: TextLoad[] = [];
  const takeCalls = () => {
    if (calls.length >= MIN_CALLS_IN_A_ROW) {
      calls.forEach(take);
    }
    calls = [];
  };
  for (const load of findTextLoads(rom)) {
    if (load.isCopied) {
      take(load);
    }
    if (isCallWithText(load)) {
      if (calls.length > 0 && !isNextCall(rom, calls[calls.length - 1], load)) {
        takeCalls();
      }
      calls.push(load);
    }
  }
  takeCalls();
  return found.size === 0 ? undefined : makeTable([...found]);
}

function makeTable(loads: readonly TextLoad[]): FoundStringTable {
  const byAddress = new Map<number, TextLoad[]>();
  for (const load of [...loads].sort((a, b) => a.codeAddress - b.codeAddress)) {
    byAddress.set(load.address, [...(byAddress.get(load.address) ?? []), load]);
  }
  const entries = [...byAddress.values()]
    .sort(([a], [b]) => a.address - b.address)
    .map(([{ address, bytes, codeAddress }, ...others], index) => ({
      index,
      address,
      bytes,
      codeAddress,
      pointerAddress: codeAddress + 1,
      ...(others.length > 0 && {
        otherPointerAddresses: others.map((other) => other.codeAddress + 1),
      }),
    }));
  const nowhere = { address: -1, pointerAddress: -1, codeAddress: -1 };
  return { source: "code", group: 0, language: null, ...nowhere, entries };
}

function* findTextLoads(rom: RomData): Generator<TextLoad> {
  for (const codeAddress of findLdx(rom)) {
    const address = ldxTarget(rom, codeAddress);
    const bytes = address === undefined ? undefined : readDisplayText(rom, address);
    if (address === undefined || bytes === undefined) {
      continue;
    }
    let next = codeAddress + INSTRUCTION_LENGTH;
    const [prefix, ldy] = Opcode.ldy;
    const opcode = rom.byteAt(next);
    const isLdy = opcode === prefix && rom.byteAt(next + 1) === ldy;
    const isCopied = isLdy && rom.wordAt(next + 2) === TEXT_BUFFER;
    if (isLdy) {
      next += INSTRUCTION_LENGTH + 1;
    } else if (opcode === Opcode.ldu || opcode === Opcode.ldd) {
      next += INSTRUCTION_LENGTH;
    }
    const isCall = rom.byteAt(next) === Opcode.jsr;
    const afterCall = isCall ? next + INSTRUCTION_LENGTH : undefined;
    yield { codeAddress, address, bytes, isCopied, afterCall };
  }
}

/**
 * Reads a text with only characters the display shows (0x20-0x5F: capitals,
 * digits and punctuation). That leaves out the developers' debug texts
 * (lower case, line feeds), which some ROMs print with the same kind of
 * code. Gives undefined for other data, and in the middle of a text.
 */
function readDisplayText(rom: RomData, position: number): Uint8Array | undefined {
  const byteBefore = rom.byteAt(position - 1);
  if (position <= 0 || (byteBefore >= 0x20 && byteBefore < 0x7f)) {
    return undefined;
  }
  const bytes = readString(rom, position, MAX_LENGTH);
  const isText = bytes && bytes.length > 0 && bytes.every((byte) => byte >= 0x20 && byte < 0x60);
  return isText ? bytes : undefined;
}

function isCallWithText({ afterCall, bytes }: TextLoad): boolean {
  const capitals = bytes.filter((byte) => byte >= 0x41 && byte <= 0x5a).length;
  return afterCall !== undefined && capitals >= MIN_CAPITALS_IN_CALLS;
}

function isNextCall(rom: RomData, previous: TextLoad, load: TextLoad): boolean {
  const { addresses } = rom;
  const bytesBetween = load.codeAddress - (previous.afterCall ?? 0);
  return (
    bytesBetween <= MAX_BYTES_BETWEEN_CALLS &&
    addresses.pageOf(load.codeAddress) === addresses.pageOf(previous.codeAddress)
  );
}
