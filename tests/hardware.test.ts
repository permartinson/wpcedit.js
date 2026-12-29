/** rom.lamps, rom.switches, rom.solenoids and rom.illumination: what is connected to the machine. */
import { describe, expect, test } from "vitest";
import { matrixNumber } from "../src/hardware/matrix.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { knownInvertedSwitches } from "./helpers/knownInvertedSwitches.js";
import { knownRoms } from "./helpers/knownRoms.js";
import { hasRom, loadRom, readRom, romFiles, romId } from "./helpers/roms.js";

const listsOf = ({ lamps, switches, solenoids, illumination }: Rom) => ({
  lamps,
  switches,
  solenoids,
  illumination,
});

const matrixNumbers = Array.from({ length: 64 }, (_, i) => matrixNumber(i + 1));

test("numbers the places of a matrix by column and row", () => {
  expect([1, 8, 9, 64].map(matrixNumber)).toEqual([11, 18, 21, 88]);
});

describe.each(romFiles)("%s", (name) => {
  const isKnown = knownRoms.has(romId(readRom(name)));

  test.skipIf(!isKnown)("has every lamp in the matrix once, in order", () => {
    const { lamps } = loadRom(name);
    expect(lamps.slice(0, 64).map(({ number }) => number)).toEqual(matrixNumbers);
    expect(lamps.slice(64).filter(({ number }) => number !== undefined)).toEqual([]);
  });

  test.skipIf(!isKnown)("has the switches of the coin door, the matrix and the flippers", () => {
    const { switches, addresses } = loadRom(name);
    const ids = switches.map(({ id }) => id);
    expect(ids.slice(0, 9)).toEqual(["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "11"]);
    expect(new Set(ids).size).toBe(ids.length);
    const flippers = ids.filter((id) => id.startsWith("F"));
    expect([0, 8]).toContain(flippers.length);
    const inMatrix = ids.slice(8, ids.length - flippers.length);
    expect(inMatrix).toEqual(matrixNumbers.slice(0, inMatrix.length).map(String));
    for (const { handlerAddress } of switches) {
      expect(() => addresses.format(handlerAddress ?? 0)).not.toThrow();
    }
  });

  test.skipIf(!isKnown)("has solenoids, flashers and general illumination", () => {
    const { solenoids, illumination } = loadRom(name);
    const flashers = solenoids.filter(({ isFlasher }) => isFlasher).map(({ number }) => number);
    const others = solenoids.filter(({ isFlasher }) => !isFlasher).map(({ number }) => number);
    // Some redemption games have no flashers.
    expect(flashers.length === 0 || flashers.length > 5).toBe(true);
    expect(others.length).toBeGreaterThanOrEqual(8);
    expect(others.filter((number) => flashers.includes(number))).toEqual([]);
    expect(illumination.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5]);
  });

  test("has the normally closed switches that PinMAME knows", () => {
    const known = knownInvertedSwitches.get(romId(readRom(name)));
    if (known === undefined) {
      return;
    }
    const closed = loadRom(name)
      .switches.filter((it) => it.isNormallyClosed && it.name !== "ALWAYS CLOSED")
      .map(({ id }) => Number(id));
    expect(closed).toEqual([...known]);
  });

  test("the map of the ROM has the tables", () => {
    const rom = loadRom(name);
    const tables = rom.space.areas().filter(({ use }) => use === "hardwareTable");
    expect(tables.length > 0).toBe(rom.lamps.length > 0);
    expect(tables.every(({ kind }) => kind === "used")).toBe(true);
  });

  test("a larger ROM has the same lists", () => {
    const rom = loadRom(name);
    const before = listsOf(rom);
    const size = rom.expandableTo.at(-1);
    const added = size === undefined ? 0 : rom.expand(size);
    const moved = before.switches.map((it) => ({
      ...it,
      handlerAddress: it.handlerAddress === undefined ? undefined : it.handlerAddress + added,
    }));
    expect(listsOf(rom)).toEqual({ ...before, switches: moved });
    expect(listsOf(WPCEdit.load(rom.toBytes()))).toEqual(listsOf(rom));
  });
});

describe.skipIf(!hasRom("mm_g11.1_0.rom"))("Medieval Madness", () => {
  test("has a closed gate and an open target", () => {
    const { switches, addresses } = loadRom("mm_g11.1_0.rom");
    const find = (id: string) => switches.find((it) => it.id === id);
    expect(find("37")).toMatchObject({ name: "CASTLE GATE", isNormallyClosed: true });
    expect(addresses.format(find("37")?.handlerAddress ?? 0)).toBe("35:4576");
    expect(find("22")).toMatchObject({ name: "COIN DOOR CLOSED", isNormallyClosed: false });
    expect(find("F2")).toEqual({
      id: "F2",
      name: "R. FLIPPER BUTTON",
      isNormallyClosed: undefined,
      handlerAddress: undefined,
      handlerParameter: undefined,
    });
  });

  test("shows a name that is changed", () => {
    const rom = loadRom("mm_g11.1_0.rom");
    const { name } = rom.lamps[0];
    const table = rom.strings
      .tables()
      .find((it) => it.language === 0 && it.entries.some(({ text }) => text === name));
    const entry = table?.entries.find(({ text }) => text === name);
    if (entry === undefined) {
      throw new Error(`There is no string ${name}.`);
    }
    rom.strings.edit(entry, "NEW NAME");
    expect(rom.lamps[0]).toEqual({ number: 11, name: "NEW NAME" });
    rom.revert();
    expect(rom.lamps[0]).toEqual({ number: 11, name });
  });

  test("has no lists if a table isn't as expected, but still its scores", () => {
    const rom = loadRom("mm_g11.1_0.rom");
    const [first] = rom.space.areas().filter(({ use }) => use === "hardwareTable");
    const data = rom.toBytes();
    data[first.start + 2] ^= 0xff;
    const broken = WPCEdit.load(data);
    expect(listsOf(broken)).toEqual({ lamps: [], switches: [], solenoids: [], illumination: [] });
    expect(broken.scores.count).toBe(rom.scores.count);
  });
});

/** Compared with the manual. The game has its own order for the lamps, so lamp 11 isn't its first. */
test.skipIf(!hasRom("jy_g11.1_2.rom"))("Junk Yard has the numbers of the manual", () => {
  const { lamps, solenoids } = loadRom("jy_g11.1_2.rom");
  expect(lamps[0]).toEqual({ number: 11, name: "TL BANK BOT" });
  expect(solenoids).toContainEqual({ number: 9, name: "TROUGH", isFlasher: false });
  expect(solenoids).toContainEqual({ number: 17, name: "1 FL DOG FACE", isFlasher: true });
});

test.skipIf(!hasRom("safe_18g.rom"))("Safe Cracker has 48 lamps outside the matrix", () => {
  const { lamps } = loadRom("safe_18g.rom");
  expect(lamps.filter(({ number }) => number === undefined)).toHaveLength(48);
});

/** Seen in register A when the code of the switches ran in an emulator. */
test.skipIf(!hasRom("tz_94h.rom"))("Twilight Zone tells its jets and its lock apart", () => {
  const { switches } = loadRom("tz_94h.rom");
  const of = (...ids: string[]) =>
    switches.filter(({ id }) => ids.includes(id)).map((it) => it.handlerParameter);
  expect(of("31", "32", "33")).toEqual([0x28, 0x29, 0x2a]);
  expect(of("84", "85", "88")).toEqual([5, 5, 5]);
  expect(of("51")).toEqual([0]);
});
