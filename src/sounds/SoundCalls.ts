import type { RomData, RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import { readSoundCallTable, SPEECH_FLAG } from "./soundCallData.js";
import type { SoundCallData, SoundCallTable } from "./soundCallData.js";
import { stepOfKind } from "./soundList.js";
import { isSpeechTrack, trackBytes } from "./trackNumber.js";
import type { TrackPlace } from "./trackNumber.js";

/** What the sound calls need from the `Rom`. */
export interface SoundCallsHost {
  readonly rom: RomData;
  write(writes: readonly RomWrite[]): void;
}

/** What the game plays with one of its sound calls. */
export interface SoundCall {
  readonly number: number;
  /**
   * The numbers of the tracks in the sound ROMs, in the order they are
   * played. Most calls have one.
   */
  readonly tracks: readonly number[];
  /** True if the tracks are in a list, with the time between them, also if there is only one. */
  readonly isList: boolean;
  /** The ROM position of the entry in the table of sound calls. */
  readonly address: number;
}

/**
 * The table of sound calls. The game's code plays a sound by the number of a
 * call, from 1, and the table tells which track in the sound ROMs it is.
 * Games also play tracks without the table, by their own numbers, mostly
 * music.
 */
export class SoundCalls {
  private table: SoundCallTable | undefined;
  private isRead = false;

  constructor(private readonly host: SoundCallsHost) {}

  /** Forgets the calls after the ROM data has changed. @internal */
  public invalidate() {
    this.table = undefined;
    this.isRead = false;
  }

  /** The number of calls: they are 1 to `count`. 0 if the game has none, or if the table can't be found. */
  public get count(): number {
    // Entry 0 is only there to fill the place.
    return Math.max(0, (this.read()?.calls.length ?? 0) - 1);
  }

  /**
   * The ROM position of the game's function that makes a call, or -1. It gets
   * the number of the call in the processor's register Y.
   */
  public get codeAddress(): number {
    return this.read()?.code ?? -1;
  }

  /** The call with a number, or undefined if there is none. */
  public get(number: number): SoundCall | undefined {
    const call = this.callAt(number);
    return (
      call && {
        number,
        tracks: call.places.map(({ track }) => track),
        isList: call.list !== undefined,
        address: call.address,
      }
    );
  }

  /** All calls. */
  public *[Symbol.iterator](): Generator<SoundCall> {
    for (let number = 1; number <= this.count; number++) {
      const call = this.get(number);
      if (call !== undefined) {
        yield call;
      }
    }
  }

  /**
   * Makes a call play another track, everywhere the game uses the call.
   * `index` is the place in `tracks`. The time that the game keeps other
   * sounds away stays as it was. Throws, and changes nothing, if the game
   * can't have a track with the number. If the track is in the sound ROMs
   * isn't known here.
   */
  public edit(number: number, track: number, index = 0) {
    const place = this.callAt(number)?.places[index];
    const table = this.read();
    if (place === undefined || table === undefined) {
      throw new WpcEditError("not-found", `There is no track ${index} in sound call ${number}.`);
    }
    const bytes = trackBytes(track, table.format);
    if (bytes === undefined) {
      throw new WpcEditError("invalid-track", `The game can't have a track ${track}.`);
    }
    const writes: RomWrite[] = [{ address: place.address, bytes }];
    if (isSpeechTrack(track) !== isSpeechTrack(place.track) && table.format.trackLength === 1) {
      writes.push(this.kindOf(place, isSpeechTrack(track)));
    }
    this.host.write(writes);
  }

  /** The table and the lists. @internal */
  public areas(): readonly { start: number; end: number }[] {
    const table = this.read();
    return table === undefined
      ? []
      : [table, ...table.calls.flatMap(({ list }) => (list ? [list] : []))];
  }

  private kindOf(place: TrackPlace, isSpeech: boolean): RomWrite {
    const { kindAddress: address } = place;
    const before = this.host.rom.byteAt(address);
    const isInList = address < place.address;
    const entryFlags = isSpeech ? before | SPEECH_FLAG : before & ~SPEECH_FLAG;
    return { address, bytes: Uint8Array.of(isInList ? stepOfKind(before, isSpeech) : entryFlags) };
  }

  private callAt(number: number): SoundCallData | undefined {
    return Number.isInteger(number) && number >= 1 ? this.read()?.calls[number] : undefined;
  }

  private read(): SoundCallTable | undefined {
    if (!this.isRead) {
      this.table = readSoundCallTable(this.host.rom);
      this.isRead = true;
    }
    return this.table;
  }
}
