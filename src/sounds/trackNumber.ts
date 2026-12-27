import type { RomData } from "../rom/RomData.js";

/** How the game stores the number of a track. */
export interface TrackFormat {
  /** 2 bytes in the games with DCS sound, and 1 in the older ones. */
  readonly trackLength: number;
}

/** A place in the ROM with the number of a track. */
export interface TrackPlace {
  readonly address: number;
  readonly track: number;
  /** The byte that tells if the track is speech. Only used in games from before DCS sound. */
  readonly kindAddress: number;
}

/**
 * In the games from before DCS sound, most of the speech has numbers of its
 * own. The game sends 0x7A and then the number to the sound board.
 */
const SPEECH = 0x7a00;
const HIGHEST_DCS_TRACK = 0xffff;

export function readTrack(
  rom: RomData,
  address: number,
  { trackLength }: TrackFormat,
  isSpeech: boolean,
): number {
  if (trackLength === 2) {
    return rom.wordAt(address);
  }
  return (isSpeech ? SPEECH : 0) + rom.byteAt(address);
}

/** The bytes for the number of a track, or undefined if the game can't have the number. */
export function trackBytes(track: number, { trackLength }: TrackFormat): Uint8Array | undefined {
  if (trackLength === 2) {
    const isValid = Number.isInteger(track) && track >= 0 && track <= HIGHEST_DCS_TRACK;
    return isValid ? Uint8Array.of(track >> 8, track & 0xff) : undefined;
  }
  const number = isSpeechTrack(track) ? track - SPEECH : track;
  return Number.isInteger(number) && number >= 0 && number <= 0xff
    ? Uint8Array.of(number)
    : undefined;
}

export function isSpeechTrack(track: number): boolean {
  return track >= SPEECH && track <= SPEECH + 0xff;
}
