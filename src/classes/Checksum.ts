import { legacy } from "../stores/Legacy.js";
import { toHex, logStr } from "../resources/Helpers.js";
import { WPC } from "../resources/Constants.js";

export class Checksum {
  public static get stored(): number {
    return (
      legacy.ctx.rom.byteAtAddr(legacy.ctx.rom.nonPagedBankAddr + WPC.ChecksumOffset) * 256 +
      legacy.ctx.rom.byteAtAddr(legacy.ctx.rom.nonPagedBankAddr + WPC.ChecksumOffset + 1)
    );
  }

  private static _getRomDelta() {
    return (
      legacy.ctx.rom.byteAtAddr(legacy.ctx.rom.nonPagedBankAddr + WPC.DeltaOffset) * 256 +
      legacy.ctx.rom.byteAtAddr(legacy.ctx.rom.nonPagedBankAddr + WPC.DeltaOffset + 1)
    );
  }

  public static get calculated(): number {
    let checksum = 0;
    for (let i = 0; i < legacy.ctx.rom.size; i++) {
      checksum += legacy.ctx.rom.byteAtAddr(i);
    }
    checksum %= 65536;
    return checksum;
  }

  public static get delta() {
    return this._getRomDelta();
  }

  private static _byteSumOf16bitVal(value: number) {
    value &= 0xffff;
    const highByte = (value >> 8) & 0xff;
    const lowByte = value & 0xff;
    return highByte + lowByte;
  }

  private static _subtractChecksumAndDeltaBytes(checksum: number) {
    const romDelta = this._getRomDelta();
    const storedChecksum = this.stored;
    return (
      checksum -
      this._byteSumOf16bitVal(romDelta) -
      this._byteSumOf16bitVal(storedChecksum)
    );
  }

  public static disable(): { data: Uint8Array; status: number } {
    const romDelta = this._getRomDelta();
    const romData = legacy.ctx.rom.data;
    let status = 0;
    if (romDelta != 0x00ff) {
      romData.set([0x00, 0xff], legacy.ctx.rom.nonPagedBankAddr + WPC.DeltaOffset);
      status = 1;
      logStr("ROM modified to disable checksum.");
    }
    return { data: romData, status: status };
  }

  public static update(version: number, force = false): { data: Uint8Array; status: number } {
    // The version number is the low byte of the checksum, but in hex.
    // Hence, some translation back and force from decimal is needed:
    version &= version;
    version = parseInt(version.toString(), 16);
    const romData = legacy.ctx.rom.data;
    const clearedChecksum = this._subtractChecksumAndDeltaBytes(
      this.calculated
    );
    let newChecksum = 0;
    let newDelta = 0;
    let checksumFound = false;
    let status = 0;

    if (
      this.stored == this.calculated &&
      version == (this.stored & 0xff) &&
      !force
    ) {
      logStr("The checksum of the ROM is correct, no need to update");
      status = 0;
    } else {
      logStr("Trying to figure out a new checksum and delta");
      for (let delta = this.delta; delta < 0xffff && !checksumFound; delta++) {
        if (delta == 0x00ff) {
          delta = 0x2345; // set another start value for the delta, just to make it prettier
        }
        for (let highByte = 0; highByte < 0xff && !checksumFound; highByte++) {
          const checksum = (highByte << 8) + version;
          if (
            clearedChecksum +
              this._byteSumOf16bitVal(delta) +
              highByte +
              version ==
            checksum
          ) {
            checksumFound = true;
            newChecksum = checksum;
            newDelta = delta;
            romData.set(
              [(newDelta >> 8) & 0xff, newDelta & 0xff],
              legacy.ctx.rom.nonPagedBankAddr + WPC.DeltaOffset
            );
            romData.set(
              [(newChecksum >> 8) & 0xff, newChecksum & 0xff],
              legacy.ctx.rom.nonPagedBankAddr + WPC.ChecksumOffset
            );
            logStr(
              `New checksum is ${toHex(newChecksum)} and delta is ${toHex(
                newDelta
              )}`
            );
            status = 1;
          }
        }
      }
      if (!checksumFound) {
        logStr(`Error: Could not figure out a new checksum`);
        status = -1;
      }
    }
    return { data: romData, status: status };
  }

  public static get isValid() {
    // checksum is valid if calculated checksum matches stored checksum
    return this.calculated == this.stored;
  }
}
