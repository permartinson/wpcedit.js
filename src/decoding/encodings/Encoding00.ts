import { FULL_FRAME_BYTES } from "../display.js";
import { RomReader } from "../../rom/RomReader.js";

//  Raw 32 bytes by 16 byes copy, no encodings.
export function decode00(src: RomReader): Uint8Array {
  const dest = new Uint8Array(FULL_FRAME_BYTES);
  for (let i = 0; i < FULL_FRAME_BYTES; i++) {
    dest[i] = src.u8();
    if (src.atEnd) {
      return dest;
    }
  }
  return dest;
}
