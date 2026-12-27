import type { RomData } from "../rom/RomData.js";
import { readTrack } from "./trackNumber.js";
import type { TrackFormat, TrackPlace } from "./trackNumber.js";

/**
 * Some sound calls lead to a list of tracks, with the time between them. It
 * is a list of steps: a byte that tells what to do, and what it needs.
 *
 *   01 time, 02 time (2 bytes): waits before the next step
 *   03: the end
 *   04, 05, 0D, 10, 13 track: plays it, on different channels
 *   0B, 0C, 0F, 12, 15 track: plays speech, see `trackNumber.ts`
 *   06 priority, 07 flags, 08 flags
 *   09, 0A, 0E, 11, 14: stops a channel
 *
 * The oldest games know the steps up to 0C. More came with new channels.
 */
const END = 0x03;
const NORMAL_STEPS: readonly number[] = [0x04, 0x05, 0x0d, 0x10, 0x13];
const SPEECH_STEPS: readonly number[] = [0x0b, 0x0c, 0x0f, 0x12, 0x15];
/** The steps that don't play a track, and how many bytes come after them. */
const OTHER_STEPS: ReadonlyMap<number, number> = new Map([
  [0x01, 1],
  [0x02, 2],
  [0x06, 1],
  [0x07, 1],
  [0x08, 1],
  [0x09, 0],
  [0x0a, 0],
  [0x0e, 0],
  [0x11, 0],
  [0x14, 0],
]);

export interface SoundList {
  readonly start: number;
  readonly end: number;
  readonly places: readonly TrackPlace[];
}

/** Reads the list at a position, or gives undefined if there is something else there. */
export function readSoundList(
  rom: RomData,
  start: number,
  format: TrackFormat,
): SoundList | undefined {
  const places: TrackPlace[] = [];
  let position = start;
  while (position < rom.size) {
    const step = rom.byteAt(position);
    if (step === END) {
      return { start, end: position + 1, places };
    }
    const isSpeech = SPEECH_STEPS.includes(step);
    if (isSpeech || NORMAL_STEPS.includes(step)) {
      const address = position + 1;
      const track = readTrack(rom, address, format, isSpeech);
      places.push({ address, track, kindAddress: position });
      position = address + format.trackLength;
    } else {
      const length = OTHER_STEPS.get(step);
      if (length === undefined) {
        return undefined;
      }
      position += 1 + length;
    }
  }
  return undefined;
}

/** The step that plays a track of the other kind on the same channel. */
export function stepOfKind(step: number, isSpeech: boolean): number {
  const channel = Math.max(NORMAL_STEPS.indexOf(step), SPEECH_STEPS.indexOf(step));
  return (isSpeech ? SPEECH_STEPS : NORMAL_STEPS)[channel];
}
