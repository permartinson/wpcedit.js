import { FIXED_ADDRESS } from "./layout.js";
import { hex } from "./hex.js";
import { log } from "./log.js";
import type { RomData } from "./RomData.js";

/** The WPC address of the delta, the 2 bytes that make the checksum come out right. */
const DELTA_ADDRESS = 0xffec;
const CHECKSUM_ADDRESS = 0xffee;
/** The checksum is 2 bytes. */
const CHECKSUM_MODULO = 0x10000;
/** A delta with this value makes the game skip the checksum check. */
const DELTA_DISABLED = 0x00ff;
/** Where to look for a new delta in a ROM with the check turned off. */
const FIRST_DELTA = 0x2345;

function byteSum(word: number): number {
  return (word >> 8) + (word & 0xff);
}

/** The checksum of a ROM. update() and disable() change the ROM. */
export class RomChecksum {
  constructor(
    private readonly rom: RomData,
    private readonly onChange: () => void,
  ) {}

  /** The checksum that the ROM says it has. */
  public get stored(): number {
    return this.rom.wordAt(this.position(CHECKSUM_ADDRESS));
  }

  /** The sum of all bytes in the ROM, modulo 0x10000. */
  public get calculated(): number {
    return this.rom.data.reduce((sum, byte) => sum + byte, 0) % CHECKSUM_MODULO;
  }

  /** The 2 bytes in the ROM that are adjusted to make the checksum come out right. */
  public get delta(): number {
    return this.rom.wordAt(this.position(DELTA_ADDRESS));
  }

  public get isValid(): boolean {
    return this.calculated === this.stored;
  }

  /**
   * Writes a new checksum to the ROM. Its last byte is the version (for
   * example 12 for 1.2, or for L-12), and stays as it is if no version is
   * given. Older games show that byte as their version, but newer ones have
   * their version somewhere else: see `rom.game.editVersion()`. Returns 1 if
   * the ROM changed, 0 if no update was needed and -1 if no checksum was
   * found.
   */
  public update(version?: number, force = false): number {
    const storedByte = this.stored & 0xff;
    const versionByte = version === undefined ? storedByte : parseInt(version.toString(), 16);
    if (this.isValid && versionByte === storedByte && !force) {
      return 0;
    }
    const found = this.findChecksum(versionByte);
    if (found === undefined) {
      log("No checksum was found for the version");
      return -1;
    }
    log(`New checksum ${hex(found.checksum)}, delta ${hex(found.delta)}`);
    this.writeWord(DELTA_ADDRESS, found.delta);
    this.writeWord(CHECKSUM_ADDRESS, found.checksum);
    this.onChange();
    return 1;
  }

  /** Turns off the checksum check. Returns 1 if the ROM changed, otherwise 0. */
  public disable(): number {
    if (this.delta === DELTA_DISABLED) {
      return 0;
    }
    this.writeWord(DELTA_ADDRESS, DELTA_DISABLED);
    this.onChange();
    return 1;
  }

  /** Finds a checksum that ends with the version byte and a delta that makes it right. */
  private findChecksum(versionByte: number): { checksum: number; delta: number } | undefined {
    const sumOfOtherBytes = this.calculated - byteSum(this.delta) - byteSum(this.stored);
    const firstDelta = this.delta === DELTA_DISABLED ? FIRST_DELTA : this.delta;
    for (let i = 0; i < CHECKSUM_MODULO; i++) {
      const delta = (firstDelta + i) % CHECKSUM_MODULO;
      for (let highByte = 0; highByte <= 0xff && delta !== DELTA_DISABLED; highByte++) {
        const checksum = (highByte << 8) + versionByte;
        const sum = sumOfOtherBytes + byteSum(delta) + byteSum(checksum);
        if ((sum - checksum) % CHECKSUM_MODULO === 0) {
          return { checksum, delta };
        }
      }
    }
    return undefined;
  }

  private position(fixedAddress: number): number {
    return this.rom.addresses.fixedStart + fixedAddress - FIXED_ADDRESS;
  }

  private writeWord(fixedAddress: number, value: number) {
    this.rom.data.set([value >> 8, value & 0xff], this.position(fixedAddress));
  }
}
