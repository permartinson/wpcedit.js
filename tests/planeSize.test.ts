/**
 * size is the number of ROM bytes a full frame image takes up,
 * including its type byte, like size in the original WPC Edit.
 * This test uses a made-up ROM with one graphics table entry.
 */
import { describe, expect, test } from "vitest";
import { RomContext } from "../src/classes/RomContext.js";

const tableAddress = 0x100;
const imageAddress = 0x38010; // WPC address 0x8010 in non-banked ROM (256 KB ROM)

function decodeImage(image: number[]) {
  const data = new Uint8Array(0x40000);
  data.set([0x80, 0x10, 0xff], tableAddress); // graphics table entry 0 -> 0x8010
  data.set(image, imageAddress);
  const ctx = new RomContext();
  ctx.rom.setRom(data);
  ctx.ffData.tableAddress = tableAddress;
  ctx.decoder.decodeFullFrameGraphic(0);
  return ctx.ffData.planes.plane0;
}

describe("size", () => {
  test("counts the bytes of a simple repeats image (0x02)", () => {
    // type, special flag byte, then: 0x11, 255 x 0x55, 255 x 0x66, 0x77 = 512 bytes
    const plane = decodeImage([
      0x02, 0xaa, 0x11, 0xaa, 0xff, 0x55, 0xaa, 0xff, 0x66, 0x77,
    ]);
    expect(plane.data[0]).toBe(0x11);
    expect(plane.data[1]).toBe(0x55);
    expect(plane.data[256]).toBe(0x66);
    expect(plane.data[511]).toBe(0x77);
    expect(plane.size).toBe(10);
  });

  test("counts the bytes of a raw image (0x00)", () => {
    const plane = decodeImage([0x00, ...new Array(512).fill(0x0f)]);
    expect(plane.size).toBe(513);
  });

  // Encodings 0x04/0x05 and 0x0A/0x0B are a bit stream: the image ends with
  // the byte that holds its last bit, also when only some bits are used.
  // Header: type 0x05, flag 0xAA, repeat bytes 0xAA, 0x00 and six 0x11.
  // "10" is the flag (repeat byte 0), "110" is 0x00 (repeat byte 1, here a
  // count of 256), "0" + 8 bits is a value written as it is.
  const header = [0x05, 0xaa, 0xaa, 0x00, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11];

  test("counts a bit stream image that ends at the end of a byte", () => {
    // Two runs of 256 x 0x00: "10 110 110" twice = 16 bits = 2 bytes.
    const plane = decodeImage([...header, 0b10110110, 0b10110110, 0x77]);
    expect(plane.size).toBe(header.length + 2);
  });

  test("counts a bit stream image that ends in the middle of a byte", () => {
    // "10 110 110", then "10 110 0 00000000" = 22 bits = 3 bytes.
    const plane = decodeImage([...header, 0b10110110, 0b10110000, 0b00000000, 0x77]);
    expect(plane.size).toBe(header.length + 3);
  });
});
