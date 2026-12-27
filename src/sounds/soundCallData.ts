import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { followPointer } from "../tables/pointers.js";
import { readTableLayout } from "../tables/romTable.js";
import type { TableLayout } from "../tables/romTable.js";
import { readSoundList } from "./soundList.js";
import type { SoundList } from "./soundList.js";
import { readTrack } from "./trackNumber.js";
import type { TrackFormat, TrackPlace } from "./trackNumber.js";

/**
 * An entry in the table of sound calls: a track (1 byte before DCS sound,
 * then 2), how long it keeps others from its channel (1 byte, or 2 in Cactus
 * Canyon), the priority, and 2 bytes with flags.
 *
 * With the first flag, the entry has the address of a list instead of a
 * track, in the same page as the table. The lists come right after the table.
 */
const LIST_FLAG = 0x01;
/** In the games from before DCS sound: the track is speech. */
export const SPEECH_FLAG = 0x02;

/** The length of an entry, and of the track in it. */
const TRACK_LENGTHS: ReadonlyMap<number, number> = new Map([
  [5, 1],
  [6, 2],
  [7, 2],
]);

/**
 * The system function that makes a sound call, the same in all games. The
 * address that it loads last is that of the pointer to the table.
 *
 *   PSHS; LEAS -3,S; STY 1,S; LDB current page; STB ,S; LDX #pointer
 */
// prettier-ignore
const SOUND_CALL: BytePattern = [
  0x34, null, 0x32, null, 0x10, 0xaf, null, 0xd6, null, 0xe7, null, 0x8e, null, null,
];
const POINTER_OFFSET = SOUND_CALL.length - 2;

/** What a sound call plays. */
export interface SoundCallData {
  /** The position of the entry in the table. */
  readonly address: number;
  readonly places: readonly TrackPlace[];
  /** Where the tracks are, if the call plays a list. */
  readonly list: SoundList | undefined;
}

export interface SoundCallTable {
  /** The function that makes a sound call. */
  readonly code: number;
  readonly start: number;
  readonly end: number;
  readonly format: TrackFormat;
  /** All entries, from 0. */
  readonly calls: readonly SoundCallData[];
}

/** Finds the table of sound calls, or gives undefined if anything in it isn't as expected. */
export function readSoundCallTable(rom: RomData): SoundCallTable | undefined {
  const [code, ...others] = findPattern(rom, SOUND_CALL, rom.addresses.fixedStart);
  if (code === undefined || others.length > 0) {
    return undefined;
  }
  const pointer = rom.addresses.toPosition(
    rom.wordAt(code + POINTER_OFFSET),
    rom.addresses.toPointer(code).page,
  );
  const start = pointer === undefined ? undefined : followPointer(rom, pointer);
  if (start === undefined) {
    return undefined;
  }
  const layout = readTableLayout(rom, start);
  const trackLength = TRACK_LENGTHS.get(layout.entryLength);
  const isInPage = layout.end <= rom.size && rom.addresses.inSameArea(start, layout.end - 1);
  if (trackLength === undefined || !isInPage) {
    return undefined;
  }
  const format = { trackLength };
  const calls = readCalls(rom, layout, format);
  return calls && { code, start, end: layout.end, format, calls };
}

function readCalls(
  rom: RomData,
  { firstEntry, count, entryLength }: TableLayout,
  format: TrackFormat,
): SoundCallData[] | undefined {
  const calls: SoundCallData[] = [];
  for (let number = 0; number < count; number++) {
    const address = firstEntry + number * entryLength;
    const call = readCall(rom, address, entryLength, format);
    if (call === undefined) {
      return undefined;
    }
    calls.push(call);
  }
  return calls;
}

function readCall(
  rom: RomData,
  address: number,
  entryLength: number,
  format: TrackFormat,
): SoundCallData | undefined {
  const kindAddress = address + entryLength - 1;
  const flags = rom.byteAt(kindAddress);
  if ((flags & LIST_FLAG) === 0) {
    const track = readTrack(rom, address, format, (flags & SPEECH_FLAG) !== 0);
    return { address, places: [{ address, track, kindAddress }], list: undefined };
  }
  const { page } = rom.addresses.toPointer(address);
  const start = rom.addresses.toPosition(rom.wordAt(address), page);
  const list = start === undefined ? undefined : readSoundList(rom, start, format);
  return list && { address, places: list.places, list };
}
