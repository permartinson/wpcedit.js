/**
 * The full frame encoder: WPCEdit.encodeFullFrame(). Made-up images check
 * each encoding and the errors. With ROM files, every full frame image in
 * every ROM is encoded, and must show exactly the same thing as the
 * original when drawn on top of a random display (so that the mask is
 * checked too). The sizes are compared with the original images.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { WPCEdit, DmdImage } from "../src/WPCEdit.js";
import { decodeFullFrameBytes, ENCODABLE } from "../src/classes/encodings/Encoder.js";
import { mergePlanes } from "../src/classes/Compose.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

/** A pseudo-random generator, so that every run tests the same bytes. */
function random(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return (x >> 16) & 0xff;
  };
}

function frame(data: Uint8Array, mask: Uint8Array | null = null) {
  return new DmdImage({ width: 128, height: 32, planes: [data], mask, encoding: 255, address: -1 });
}

/** What the game shows when the image is drawn on top of `below`. */
function shown(below: Uint8Array, image: DmdImage) {
  const empty = new Uint8Array(512);
  return mergePlanes(
    below,
    image.planes[0],
    image.mask ?? empty,
    image.xor ?? empty,
    image.xorFlags ?? empty,
  );
}

/** What the game shows for encoded bytes, drawn on top of `below`. */
function shownBytes(below: Uint8Array, bytes: Uint8Array) {
  const decoded = decodeFullFrameBytes(bytes)!;
  return shown(below, frame(decoded.data, decoded.skipped));
}

const next = random(1);
const noise = Uint8Array.from({ length: 512 }, () => next());
const stripes = Uint8Array.from({ length: 512 }, (_, i) =>
  Math.floor(i / 16) % 4 == 0 ? 0xff : 0x00,
);
const empty = new Uint8Array(512);
const below = Uint8Array.from({ length: 512 }, (_, i) => (i * 37) & 0xff);

describe("encodeFullFrame", () => {
  for (const [label, data] of [
    ["an empty image", empty],
    ["stripes", stripes],
    ["noise", noise],
  ] as const) {
    test(`writes ${label} in every encoding, and each one decodes to the image`, () => {
      for (const encoding of ENCODABLE) {
        const result = WPCEdit.encodeFullFrame(frame(data), { encodings: [encoding] });
        expect(result.encoding).toBe(encoding);
        expect(result.bytes[0]).toBe(encoding);
        expect(Array.from(shownBytes(below, result.bytes))).toEqual(Array.from(data));
      }
    });
  }

  test("chooses the smallest encoding, and lists the others", () => {
    const result = WPCEdit.encodeFullFrame(frame(stripes));
    expect(result.bytes.length).toBe(result.candidates[0].size);
    expect(result.candidates.length).toBe(ENCODABLE.length);
    const sizes = result.candidates.map((c) => c.size);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    // A raw image is the largest: 1 type byte and 512 bytes.
    expect(result.candidates.find((c) => c.encoding == 0)?.size).toBe(513);
    expect(result.bytes.length).toBeLessThan(40);
  });

  test("keeps the preferred encoding when it is as small as the smallest", () => {
    // The empty image is the same size in the column and the row variant.
    const first = WPCEdit.encodeFullFrame(frame(empty));
    const same = first.candidates
      .filter((c) => c.size == first.bytes.length)
      .map((c) => c.encoding);
    const preferred = same[same.length - 1];
    expect(WPCEdit.encodeFullFrame(frame(empty), { prefer: preferred }).encoding).toBe(preferred);
  });

  test("skips the masked bytes, and only uses 0x08-0x0B for an image with a mask", () => {
    const mask = Uint8Array.from({ length: 512 }, (_, i) => (i % 16 < 4 ? 0xff : 0x00));
    const result = WPCEdit.encodeFullFrame(frame(noise, mask));
    expect(result.candidates.map((c) => c.encoding).sort((a, b) => a - b)).toEqual([
      0x08, 0x09, 0x0a, 0x0b,
    ]);
    const expected = shown(below, frame(noise, mask));
    expect(Array.from(shownBytes(below, result.bytes))).toEqual(Array.from(expected));
    // The masked bytes show what was below.
    expect(shownBytes(below, result.bytes)[0]).toBe(below[0]);
  });

  test("takes XOR with the value 0 as mask", () => {
    const flags = Uint8Array.from({ length: 512 }, (_, i) => (i < 32 ? 0xff : 0x00));
    // Like the decoder gives it: 0 in the plane where the XOR data is.
    const data = noise.map((b, i) => (i < 32 ? 0 : b));
    const image = new DmdImage({
      width: 128,
      height: 32,
      planes: [data],
      xor: empty,
      xorFlags: flags,
      encoding: 6,
      address: -1,
    });
    const result = WPCEdit.encodeFullFrame(image);
    expect(Array.from(shownBytes(below, result.bytes))).toEqual(Array.from(shown(below, image)));
  });

  test("refuses XOR that flips pixels, a mask byte that covers part of 8 pixels, and the wrong size", () => {
    const flags = new Uint8Array(512).fill(0xff);
    const xor = new Uint8Array(512).fill(0x0f);
    const image = new DmdImage({
      width: 128,
      height: 32,
      planes: [noise],
      xor,
      xorFlags: flags,
      encoding: 6,
      address: -1,
    });
    expect(() => WPCEdit.encodeFullFrame(image)).toThrow(/XOR/);
    const mask = new Uint8Array(512);
    mask[17] = 0x0f;
    expect(() => WPCEdit.encodeFullFrame(frame(noise, mask))).toThrow(
      /byte 17 \(row 1, pixels 8-15\)/,
    );
    const small = new DmdImage({
      width: 16,
      height: 8,
      planes: [new Uint8Array(16)],
      encoding: 0,
      address: -1,
    });
    expect(() => WPCEdit.encodeFullFrame(small)).toThrow(/128 x 32/);
    expect(() =>
      WPCEdit.encodeFullFrame(frame(noise, new Uint8Array(512).fill(0xff)), { encodings: [0x01] }),
    ).toThrow(/mask/);
  });
});

describe.skipIf(romFiles.length == 0)("encodeFullFrame on every image in the ROMs", () => {
  test.each(romFiles)(
    "%s",
    (name) => {
      let rom;
      try {
        rom = WPCEdit.load(new Uint8Array(readFileSync(join(romDir, name))));
      } catch {
        return; // Funhouse and other ROMs without DMD graphics can't be loaded.
      }
      const backgrounds = [new Uint8Array(512), noise];
      let images = 0;
      let flipping = 0;
      let original = 0;
      let encoded = 0;
      let larger = 0;
      for (let index = 0; index < rom.fullFrames.count; index++) {
        const image = rom.fullFrames.get(index);
        if (image === null) {
          continue;
        }
        if (image.xorFlags?.some((f, i) => f != 0 && image.xor![i] != 0)) {
          flipping++; // XOR that flips pixels can't be encoded.
          continue;
        }
        images++;
        const result = WPCEdit.encodeFullFrame(image);
        for (const background of backgrounds) {
          expect(shownBytes(background, result.bytes), `image ${index}`).toEqual(
            shown(background, image),
          );
        }
        const size = rom.context.ffData.planes.plane0.size;
        original += size;
        encoded += result.bytes.length;
        if (result.bytes.length > size) {
          larger++;
        }
      }
      console.log(
        `${name}: ${images} images (${flipping} with XOR skipped), ${original} bytes as in the ROM, ${encoded} encoded, ${larger} larger than in the ROM`,
      );
      expect(encoded).toBeLessThanOrEqual(original);
    },
    60_000,
  ); // goes through every image twice: slow on some computers
});
