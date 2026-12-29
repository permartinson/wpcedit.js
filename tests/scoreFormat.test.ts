/** findScoreFormat(): how the game shows a score, from its code. With made-up ROMs. */
import { describe, expect, test } from "vitest";
import { findScoreFormat } from "../src/game/highScoreData.js";
import { makeRom } from "./helpers/madeUpRom.js";

/** The function that shows a score of 5 bytes, where the 2 bytes come before `after` others. */
const showScore = (after: number) => [
  0x8e,
  0x17,
  0x00,
  0xec,
  0xc4,
  0xed,
  0x1e - after,
  0x30,
  0x1b,
  0x86,
  5,
  0x31,
  0x23,
];
const MILLIONS = showScore(3);

describe("findScoreFormat()", () => {
  test("reads the unit and the length", () => {
    expect(findScoreFormat(makeRom([[0x100, MILLIONS]]))).toEqual({ length: 5, unit: 1_000_000 });
    expect(findScoreFormat(makeRom([[0x100, showScore(0)]]))).toEqual({ length: 5, unit: 1 });
  });

  test("allows several copies of the function", () => {
    const rom = makeRom([
      [0x100, MILLIONS],
      [0x4100, MILLIONS],
    ]);
    expect(findScoreFormat(rom)).toEqual({ length: 5, unit: 1_000_000 });
  });

  test("gives nothing if there is no such function, or if they differ", () => {
    expect(findScoreFormat(makeRom([]))).toBeUndefined();
    const different = makeRom([
      [0x100, MILLIONS],
      [0x4100, showScore(0)],
    ]);
    expect(findScoreFormat(different)).toBeUndefined();
  });
});
