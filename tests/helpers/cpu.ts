/** The 6809 processor of WPC-EMU, which runs the games' own code in some tests. */
import { createRequire } from "node:module";

export interface Cpu {
  regPC: number;
  regA: number;
  regB: number;
  regX: number;
  regY: number;
  regU: number;
  regS: number;
  regDP: number;
  /** The flags. */
  regCC: number;
  step(): number;
}

interface CpuModule {
  getInstance(
    write: (address: number, value: number) => void,
    read: (address: number) => number,
  ): Cpu;
}

export const { getInstance: makeCpu } = createRequire(import.meta.url)(
  "wpc-emu/lib/boards/up/cpu6809.js",
) as CpuModule;
