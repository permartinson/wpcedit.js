/**
 * Unit tests for the full frame image encodings, with made-up ROMs.
 * Each test shows a difference from DMD.cpp that has been fixed.
 */
import { describe, expect, test } from "vitest";
import { ROM } from "../src/stores/ROM.js";
import { DmdDecoder } from "../src/classes/DmdDecoder.js";
import { FullFrameImageData } from "../src/stores/FullFrameImageData.js";

const tableAddress = 0x100;
const imageAddress = 0x38010; // WPC address 0x8010 in non-banked ROM (256 KB ROM)

function decodeImage(image: number[]) {
  const data = new Uint8Array(0x40000);
  data.set([0x80, 0x10, 0xff], tableAddress); // graphics table entry 0 -> 0x8010
  data.set(image, imageAddress);
  ROM.setRom(data);
  FullFrameImageData.init();
  FullFrameImageData.tableAddress = tableAddress;
  DmdDecoder.decodeFullFrameGraphic(0);
  return FullFrameImageData.planes.plane0;
}

describe("encoding 0x00 (raw)", () => {
  test("keeps all 512 bytes of the image", () => {
    const pixels = Array.from({ length: 512 }, (_, i) => i & 0xff);
    const plane = decodeImage([0x00, ...pixels]);
    expect(plane.data.length).toBe(512);
    expect(Array.from(plane.data)).toEqual(pixels);
  });
});
