import { WPC } from "../../rom/Constants.js";
import { RomReader } from "../../rom/RomReader.js";

//  Raw 32 bytes by 16 byes copy, no encodings.
export function decode00(src: RomReader): Uint8Array {
  const dest = new Uint8Array(WPC.DmdPageBytes);
  for (let i = 0; i < WPC.DmdPageBytes; i++) {
    dest[i] = src.u8();
    if (src.atEnd) {
      return dest;
    }
  }
  return dest;
}
