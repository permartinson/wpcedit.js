import { WPC, WriteTypes } from "../rom/Constants.js";
import { RomData } from "../rom/RomData.js";
import { RomReader } from "../rom/RomReader.js";
import type { DmdImage } from "../images/DmdImage.js";
import { decode00 } from "../decoding/encodings/Encoding00.js";
import { decode01, decode02 } from "../decoding/encodings/Encoding01or02.js";
import { decode04, decode05 } from "../decoding/encodings/Encoding04or05.js";
import { decode08, decode09 } from "../decoding/encodings/Encoding08or09.js";
import { decode0A, decode0B } from "../decoding/encodings/Encoding0Aor0B.js";

/**
 * Encodes full frame images (128 x 32, one plane) in the ways the game can
 * decode them, and finds the one that takes the least room.
 *
 * Each encoding writes its bytes in an order: rows (left to right, top to
 * bottom, like the plane data) or columns (top to bottom, one 8-pixel
 * column at a time, starting at the top left): 0x01, 0x04, 0x08 and 0x0A
 * write columns, and 0x02, 0x05, 0x09 and 0x0B write rows.
 *
 * Encodings 0x08 to 0x0B can skip bytes (leave what is on the display), so
 * they are the only ones for an image with a mask. Encodings 0x06/0x07 (XOR)
 * and 0x03 (unknown) are never written.
 */

/** A full frame image to encode: the plane, and the mask if it has one. */
export interface FullFrameInput {
  /** 512 bytes, 16 per row, the lowest bit of a byte is the leftmost pixel. */
  readonly data: Uint8Array;
  /**
   * 512 bytes in the same layout: 0xFF where the 8 pixels are transparent
   * (the game skips them), 0x00 where they are written. Null for none.
   */
  readonly mask: Uint8Array | null;
}

/**
 * The plane and mask of a full frame DmdImage, for the encoder. XOR data
 * with the value 0 leaves the display as it is, like a mask, and counts as
 * one. Throws for other XOR data and for the wrong size.
 */
export function fullFrameInput(image: DmdImage): FullFrameInput {
  if (image.width != WPC.DmdCols || image.height != WPC.DmdRows) {
    throw new Error(`A full frame image is 128 x 32 pixels, not ${image.width} x ${image.height}.`);
  }
  const flags = image.xorFlags;
  if (flags !== null && flags.some((b) => b != 0)) {
    const xor = image.xor;
    if (xor !== null && xor.some((b, i) => flags[i] != 0 && b != 0)) {
      throw new Error("The image flips pixels with XOR, which the encoder doesn't write.");
    }
    const mask = new Uint8Array(WPC.DmdPageBytes);
    for (let i = 0; i < mask.length; i++) {
      mask[i] = flags[i] != 0 || (image.mask !== null && image.mask[i] != 0) ? 0xff : 0x00;
    }
    return { data: image.planes[0], mask };
  }
  return { data: image.planes[0], mask: image.mask };
}

/** One way an image can be encoded. */
export interface EncodingCandidate {
  /** The encoding (the type byte, 0x00-0x0B). */
  readonly encoding: number;
  /** The number of bytes, with the type byte. */
  readonly size: number;
}

/** The result of `encodeFullFrame()`. */
export interface EncodeResult {
  /** The encoding that was chosen. */
  readonly encoding: number;
  /** The bytes to write in the ROM, starting with the type byte. */
  readonly bytes: Uint8Array;
  /** Every encoding that was tried and can show the image, smallest first. */
  readonly candidates: readonly EncodingCandidate[];
}

/** The order of the 512 plane bytes when an encoding writes in `direction`. */
function order(direction: number): number[] {
  const rowBytes = WPC.DmdCols / 8;
  const result: number[] = [];
  if (direction == WriteTypes.Rows) {
    for (let i = 0; i < WPC.DmdPageBytes; i++) {
      result.push(i);
    }
  } else {
    for (let col = 0; col < rowBytes; col++) {
      for (let row = 0; row < WPC.DmdRows; row++) {
        result.push(row * rowBytes + col);
      }
    }
  }
  return result;
}

const ROWS = order(WriteTypes.Rows);
const COLUMNS = order(WriteTypes.Columns);

/** The plane bytes in the order of `direction`. */
function stream(data: Uint8Array, direction: number): number[] {
  return (direction == WriteTypes.Rows ? ROWS : COLUMNS).map((i) => data[i]);
}

// ---------------------------------------------------------------- 0x00

function encode00(input: FullFrameInput): Uint8Array {
  const bytes = new Uint8Array(1 + WPC.DmdPageBytes);
  bytes[0] = 0x00;
  bytes.set(input.data, 1);
  return bytes;
}

// ---------------------------------------------------------- 0x01 / 0x02

/**
 * Simple repeats: bytes are written as they are, and `flag count value`
 * writes `value` `count` times (0 means 256). A byte equal to the flag must
 * be written as a repeat.
 */
function encode01or02Size(values: number[], flag: number): number {
  let size = 2;
  for (let i = 0; i < values.length;) {
    const v = values[i];
    let run = 1;
    while (i + run < values.length && values[i + run] == v && run < 256) {
      run++;
    }
    if (v == flag || run > 3) {
      size += 3;
    } else {
      size += run;
    }
    i += run;
  }
  return size;
}

function encode01or02(values: number[], type: number): Uint8Array {
  // The flag that gives the smallest result, among the bytes the image
  // uses least (any byte it doesn't use at all is as good as another).
  let flag = 0;
  let best = Infinity;
  for (const f of leastUsed(values, 4)) {
    const size = encode01or02Size(values, f);
    if (size < best) {
      best = size;
      flag = f;
    }
  }
  const out = [type, flag];
  for (let i = 0; i < values.length;) {
    const v = values[i];
    let run = 1;
    while (i + run < values.length && values[i + run] == v && run < 256) {
      run++;
    }
    if (v == flag || run > 3) {
      out.push(flag, run & 0xff, v);
    } else {
      for (let j = 0; j < run; j++) {
        out.push(v);
      }
    }
    i += run;
  }
  return new Uint8Array(out);
}

// ------------------------------------------------------------ bit stream

/** Writes the bit stream of encodings 0x04/0x05 and 0x0A/0x0B. */
class BitWriter {
  public readonly bytes: number[] = [];
  private mask = 0;

  public bit(set: boolean) {
    if (this.mask == 0) {
      this.bytes.push(0);
      this.mask = 0x80;
    }
    if (set) {
      this.bytes[this.bytes.length - 1] |= this.mask;
    }
    this.mask >>= 1;
  }

  /**
   * Writes a value: as one of the 8 repeat bytes (a 1 bit, then as many 1
   * bits as its place, then a 0 bit unless the place is 7), or as a 0 bit
   * and the 8 bits of the value.
   */
  public value(v: number, dictionary: Dictionary) {
    const k = dictionary.place[v];
    if (k >= 0) {
      this.bit(true);
      for (let i = 0; i < k; i++) {
        this.bit(true);
      }
      if (k < 7) {
        this.bit(false);
      }
      return;
    }
    this.bit(false);
    for (let m = 0x80; m; m >>= 1) {
      this.bit((v & m) != 0);
    }
  }
}

/** The 8 repeat bytes of a header, with the place and bit cost of every value. */
class Dictionary {
  /** The place of each value 0-255 among the repeat bytes, or -1. */
  public readonly place = new Int8Array(256).fill(-1);
  /** The number of bits each value 0-255 takes in the bit stream. */
  public readonly cost = new Uint8Array(256).fill(9);

  constructor(public readonly bytes: number[]) {
    for (let k = bytes.length - 1; k >= 0; k--) {
      this.place[bytes[k]] = k;
      this.cost[bytes[k]] = k < 7 ? k + 2 : 8;
    }
  }

  /** The 8 most frequent values, most frequent first, filled up to 8. */
  public static mostFrequent(counts: Uint32Array): Dictionary {
    const order = Array.from({ length: 256 }, (_, v) => v).sort(
      (a, b) => counts[b] - counts[a] || a - b,
    );
    return new Dictionary(order.slice(0, 8));
  }
}

/** How many times each byte value is in the values. */
function count(values: number[]): Uint32Array {
  const counts = new Uint32Array(256);
  for (const v of values) {
    counts[v]++;
  }
  return counts;
}

/** The `n` bytes the values use least, unused ones first. */
function leastUsed(values: number[], n: number): number[] {
  const counts = count(values);
  return Array.from({ length: 256 }, (_, v) => v)
    .sort((a, b) => counts[a] - counts[b] || a - b)
    .slice(0, n);
}

// ---------------------------------------------------------- 0x04 / 0x05

/**
 * Complex repeats: like 0x01/0x02, but every value goes through the bit
 * stream, where the 8 repeat bytes of the header take 2-8 bits.
 */
function symbols0405(values: number[], flag: number, dictionary: Dictionary): number[] {
  const cost = dictionary.cost;
  const out: number[] = [];
  for (let i = 0; i < values.length;) {
    const v = values[i];
    let run = 1;
    while (i + run < values.length && values[i + run] == v && run < 256) {
      run++;
    }
    const runCost = cost[flag] + cost[run & 0xff] + cost[v];
    if (v == flag || runCost < run * cost[v]) {
      out.push(flag, run & 0xff, v);
      i += run;
    } else {
      out.push(v);
      i++;
    }
  }
  return out;
}

function encode04or05(values: number[], type: number): Uint8Array {
  const counts = count(values);
  let best: [number, number[], Dictionary] | null = null;
  let bestBits = Infinity;
  for (const flag of leastUsed(values, 4)) {
    let dictionary = Dictionary.mostFrequent(counts);
    for (let round = 0; round < 4; round++) {
      const symbols = symbols0405(values, flag, dictionary);
      let bits = 0;
      for (const s of symbols) {
        bits += dictionary.cost[s];
      }
      if (bits < bestBits) {
        bestBits = bits;
        best = [flag, symbols, dictionary];
      }
      dictionary = Dictionary.mostFrequent(count(symbols));
    }
  }
  const [flag, symbols, dictionary] = best!;
  const bits = new BitWriter();
  for (const s of symbols) {
    bits.value(s, dictionary);
  }
  return new Uint8Array([type, flag, ...dictionary.bytes, ...bits.bytes]);
}

// ------------------------------------------------- 0x08-0x0B: skips

/**
 * The values of encodings 0x08-0x0B: a first value (not 0 when the image
 * starts with written bytes, 0 when it starts with skipped bytes), then
 * pairs of "count, that many bytes" and "count of bytes to skip", each
 * count at most 255. The stream ends when the plane is full.
 */
function skipSymbols(values: number[], skipped: boolean[], first: number): number[] {
  const out: number[] = [];
  let i = 0;
  const n = values.length;
  const startWithSkips = skipped[0];
  out.push(startWithSkips ? 0 : first);
  let writing = !startWithSkips;
  while (i < n) {
    let run = 0;
    while (i + run < n && skipped[i + run] != writing && run < 255) {
      run++;
    }
    out.push(run);
    if (writing) {
      for (let j = 0; j < run; j++) {
        out.push(values[i + j]);
      }
    }
    i += run;
    writing = !writing;
  }
  return out;
}

function encode08or09(values: number[], skipped: boolean[], type: number): Uint8Array {
  return new Uint8Array([type, ...skipSymbols(values, skipped, 1)]);
}

function encode0Aor0B(values: number[], skipped: boolean[], type: number): Uint8Array {
  let dictionary = Dictionary.mostFrequent(count(skipSymbols(values, skipped, 1)));
  let best: [number[], Dictionary] | null = null;
  let bestBits = Infinity;
  for (let round = 0; round < 4; round++) {
    // The first value only has to be non-zero: use the cheapest one.
    const first = dictionary.bytes.find((v) => v != 0) ?? 1;
    const symbols = skipSymbols(values, skipped, first);
    let bits = 0;
    for (const s of symbols) {
      bits += dictionary.cost[s];
    }
    if (bits < bestBits) {
      bestBits = bits;
      best = [symbols, dictionary];
    }
    dictionary = Dictionary.mostFrequent(count(symbols));
  }
  const [symbols, chosen] = best!;
  const bits = new BitWriter();
  for (const s of symbols) {
    bits.value(s, chosen);
  }
  return new Uint8Array([type, ...chosen.bytes, ...bits.bytes]);
}

// ----------------------------------------------------------- checking

let scratch: RomData | null = null;

/** What the library's decoder makes of encoded bytes. */
export interface DecodedFullFrame {
  readonly data: Uint8Array;
  readonly skipped: Uint8Array;
  /** The number of bytes the decoder read, with the type byte. */
  readonly size: number;
}

/**
 * Decodes the bytes of a full frame image (starting with the type byte)
 * with the library's own decoder. Returns null for encodings that aren't
 * written by the encoder (0x03, 0x06, 0x07 and unknown ones).
 */
export function decodeFullFrameBytes(bytes: Uint8Array): DecodedFullFrame | null {
  if (scratch === null) {
    scratch = new RomData();
    scratch.setRom(new Uint8Array(0x40000));
  }
  const rom = scratch;
  // Bytes after the image are 0xFF, so a decoder that reads too far is noticed by its size.
  rom.data.fill(0xff, 0, bytes.length + 1024);
  rom.data.set(bytes, 0);
  const src = new RomReader(rom, 1);
  const empty = new Uint8Array(WPC.DmdPageBytes);
  let result: [Uint8Array, Uint8Array] | null = null;
  switch (bytes[0] & 0x0f) {
    case 0x00:
      result = [decode00(src), empty];
      break;
    case 0x01:
      result = [decode01(src), empty];
      break;
    case 0x02:
      result = [decode02(src), empty];
      break;
    case 0x04:
      result = [decode04(src), empty];
      break;
    case 0x05:
      result = [decode05(src), empty];
      break;
    case 0x08: {
      const [data, skipped] = decode08(src);
      result = [data, skipped];
      break;
    }
    case 0x09: {
      const [data, skipped] = decode09(src);
      result = [data, skipped];
      break;
    }
    case 0x0a: {
      const [data, skipped] = decode0A(src);
      result = [data, skipped];
      break;
    }
    case 0x0b: {
      const [data, skipped] = decode0B(src);
      result = [data, skipped];
      break;
    }
  }
  return result === null ? null : { data: result[0], skipped: result[1], size: src.pos };
}

/** True if the bytes decode to exactly the input, and the decoder reads all of them and no more. */
function decodesTo(bytes: Uint8Array, input: FullFrameInput): boolean {
  const decoded = decodeFullFrameBytes(bytes);
  if (decoded === null || decoded.size != bytes.length) {
    return false;
  }
  for (let i = 0; i < WPC.DmdPageBytes; i++) {
    const masked = input.mask !== null && input.mask[i] != 0;
    if (decoded.skipped[i] != (masked ? 0xff : 0x00)) {
      return false;
    }
    if (decoded.data[i] != (masked ? 0 : input.data[i])) {
      return false;
    }
  }
  return true;
}

// ------------------------------------------------------------- choosing

/** Options for `encodeFullFrame()`. */
export interface EncodeOptions {
  /** Only try these encodings. */
  readonly encodings?: readonly number[];
  /** When several encodings are equally small, choose this one. */
  readonly prefer?: number;
}

/** All encodings the encoder writes. */
export const ENCODABLE = [0x00, 0x01, 0x02, 0x04, 0x05, 0x08, 0x09, 0x0a, 0x0b];

/**
 * Encodes a full frame image in every encoding that can show it, checks
 * each by decoding it with the library's decoder, and returns the
 * smallest. An image with a mask can only use 0x08-0x0B. Throws if the
 * image has the wrong size or a mask byte that isn't 0x00 or 0xFF.
 */
export function encodeFullFrameInput(
  input: FullFrameInput,
  options: EncodeOptions = {},
): EncodeResult {
  if (input.data.length != WPC.DmdPageBytes) {
    throw new Error(
      `A full frame image is ${WPC.DmdPageBytes} bytes (128 x 32 pixels), not ${input.data.length}.`,
    );
  }
  if (input.mask !== null) {
    if (input.mask.length != WPC.DmdPageBytes) {
      throw new Error(`The mask must be ${WPC.DmdPageBytes} bytes, like the image.`);
    }
    const bad = input.mask.findIndex((b) => b != 0x00 && b != 0xff);
    if (bad >= 0) {
      throw new Error(
        `The mask covers 8 pixels per byte, so each byte must be 0x00 or 0xFF: byte ${bad} (row ${Math.floor(bad / 16)}, pixels ${(bad % 16) * 8}-${(bad % 16) * 8 + 7}) is not.`,
      );
    }
  }
  const masked = input.mask !== null && input.mask.some((b) => b != 0);
  const mask = masked ? input.mask : null;
  const image: FullFrameInput = { data: input.data, mask };
  const allowed = options.encodings ?? ENCODABLE;
  const tries: [number, () => Uint8Array][] = [];
  const skipped = (direction: number) =>
    stream(mask ?? new Uint8Array(WPC.DmdPageBytes), direction).map((b) => b != 0);
  const values = (direction: number) => {
    const skip = skipped(direction);
    return stream(input.data, direction).map((b, i) => (skip[i] ? 0 : b));
  };
  if (!masked) {
    tries.push([0x00, () => encode00(image)]);
    tries.push([0x01, () => encode01or02(values(WriteTypes.Columns), 0x01)]);
    tries.push([0x02, () => encode01or02(values(WriteTypes.Rows), 0x02)]);
    tries.push([0x04, () => encode04or05(values(WriteTypes.Columns), 0x04)]);
    tries.push([0x05, () => encode04or05(values(WriteTypes.Rows), 0x05)]);
  }
  tries.push([
    0x08,
    () => encode08or09(values(WriteTypes.Columns), skipped(WriteTypes.Columns), 0x08),
  ]);
  tries.push([0x09, () => encode08or09(values(WriteTypes.Rows), skipped(WriteTypes.Rows), 0x09)]);
  tries.push([
    0x0a,
    () => encode0Aor0B(values(WriteTypes.Columns), skipped(WriteTypes.Columns), 0x0a),
  ]);
  tries.push([0x0b, () => encode0Aor0B(values(WriteTypes.Rows), skipped(WriteTypes.Rows), 0x0b)]);

  const results: { encoding: number; bytes: Uint8Array }[] = [];
  for (const [encoding, encode] of tries) {
    if (!allowed.includes(encoding)) {
      continue;
    }
    const bytes = encode();
    if (decodesTo(bytes, image)) {
      results.push({ encoding, bytes });
    }
  }
  if (results.length == 0) {
    throw new Error(
      masked
        ? "None of the allowed encodings can show an image with a mask (only 0x08-0x0B can)."
        : "None of the allowed encodings could encode the image.",
    );
  }
  results.sort(
    (a, b) =>
      a.bytes.length - b.bytes.length ||
      (b.encoding == options.prefer ? 1 : 0) - (a.encoding == options.prefer ? 1 : 0) ||
      a.encoding - b.encoding,
  );
  return {
    encoding: results[0].encoding,
    bytes: results[0].bytes,
    candidates: results.map((r) => ({ encoding: r.encoding, size: r.bytes.length })),
  };
}
