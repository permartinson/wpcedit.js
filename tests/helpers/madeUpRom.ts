/**
 * Made-up 256 KB ROMs, for tests that need no ROM files. In a 256 KB ROM the
 * fixed WPC addresses 0x8000-0xFFFF are at ROM positions 0x38000-0x3FFFF.
 */
import { RomData } from "../../src/rom/RomData.js";

export const FIRST_PAGE = 0xf0;

export type RomContents = [position: number, bytes: number[]][];

export function makeRom(contents: RomContents): RomData {
  const data = new Uint8Array(0x40000);
  data[0] = FIRST_PAGE;
  for (const [position, bytes] of contents) {
    data.set(bytes, position);
  }
  const rom = new RomData();
  rom.setRom(data);
  return rom;
}
