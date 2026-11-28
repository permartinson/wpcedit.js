import { legacy } from "../stores/Legacy.js";
import type { RomData } from "../stores/ROM.js";
import { toHex, logStr } from "../resources/Helpers.js";
import { WPC } from "../resources/Constants.js";

/** The checksum of one ROM. update() and disable() change the ROM data in place. */
export class ChecksumCalc {
  constructor(private readonly rom: RomData) {}

  private word(offset: number): number {
    const addr = this.rom.nonPagedBankAddr + offset;
    return this.rom.byteAtAddr(addr) * 256 + this.rom.byteAtAddr(addr + 1);
  }

  public get stored(): number {
    return this.word(WPC.ChecksumOffset);
  }

  public get delta(): number {
    return this.word(WPC.DeltaOffset);
  }

  public get calculated(): number {
    const data = this.rom.data;
    let checksum = 0;
    for (let i = 0; i < this.rom.size; i++) {
      checksum += data[i];
    }
    return checksum % 65536;
  }

  public get isValid(): boolean {
    return this.calculated == this.stored;
  }

  private static byteSumOf16bitVal(value: number) {
    value &= 0xffff;
    return ((value >> 8) & 0xff) + (value & 0xff);
  }

  /** Sets the delta to 0x00FF. Returns 1 if the ROM changed, otherwise 0. */
  public disable(): number {
    if (this.delta == 0x00ff) {
      return 0;
    }
    this.rom.data.set([0x00, 0xff], this.rom.nonPagedBankAddr + WPC.DeltaOffset);
    logStr("ROM modified to disable checksum.");
    return 1;
  }

  /**
   * Finds a new checksum and delta for the version number, and writes them
   * to the ROM. Returns 1 if the ROM changed, 0 if no update was needed and
   * -1 if no checksum was found.
   */
  public update(version: number, force = false): number {
    // The version number is the low byte of the checksum, but in hex.
    // Hence, some translation back and force from decimal is needed:
    version = parseInt(version.toString(), 16);
    const romData = this.rom.data;
    const stored = this.stored;
    const calculated = this.calculated;
    const clearedChecksum =
      calculated -
      ChecksumCalc.byteSumOf16bitVal(this.delta) -
      ChecksumCalc.byteSumOf16bitVal(stored);

    if (stored == calculated && version == (stored & 0xff) && !force) {
      logStr("The checksum of the ROM is correct, no need to update");
      return 0;
    }
    logStr("Trying to figure out a new checksum and delta");
    for (let delta = this.delta; delta < 0xffff; delta++) {
      if (delta == 0x00ff) {
        delta = 0x2345; // set another start value for the delta, just to make it prettier
      }
      for (let highByte = 0; highByte < 0xff; highByte++) {
        const checksum = (highByte << 8) + version;
        if (clearedChecksum + ChecksumCalc.byteSumOf16bitVal(delta) + highByte + version == checksum) {
          romData.set([(delta >> 8) & 0xff, delta & 0xff], this.rom.nonPagedBankAddr + WPC.DeltaOffset);
          romData.set([(checksum >> 8) & 0xff, checksum & 0xff], this.rom.nonPagedBankAddr + WPC.ChecksumOffset);
          logStr(`New checksum is ${toHex(checksum)} and delta is ${toHex(delta)}`);
          return 1;
        }
      }
    }
    logStr(`Error: Could not figure out a new checksum`);
    return -1;
  }
}

/** The checksum of the ROM in the old static API. */
export class Checksum {
  private static get current() {
    return new ChecksumCalc(legacy.ctx.rom);
  }

  public static get stored(): number {
    return this.current.stored;
  }

  public static get calculated(): number {
    return this.current.calculated;
  }

  public static get delta() {
    return this.current.delta;
  }

  public static get isValid() {
    return this.current.isValid;
  }

  public static disable(): { data: Uint8Array; status: number } {
    const status = this.current.disable();
    return { data: legacy.ctx.rom.data, status };
  }

  public static update(version: number, force = false): { data: Uint8Array; status: number } {
    const status = this.current.update(version, force);
    return { data: legacy.ctx.rom.data, status };
  }
}
