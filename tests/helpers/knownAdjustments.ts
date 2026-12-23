/**
 * Some adjustments that show what the library can read, as the game shows
 * them, by the first 10 characters of the ROM's SHA-1. The default values
 * were read from the memory of each game after a factory reset in WPC-EMU,
 * with all 16 settings of the switches for the country.
 */
export interface KnownAdjustment {
  readonly id: string;
  readonly game: string;
  readonly name: string;
  readonly default: string;
  readonly variants?: readonly string[];
  readonly dependsOn?: "country" | "pricing";
  /** The choices, or the lowest and highest number. */
  readonly values: readonly string[];
}

const medievalMadness = { id: "92cbe21802", game: "Medieval Madness 1.09" };
const blackRose = { id: "a64dd212da", game: "Black Rose L-4" };
const theatreOfMagic = { id: "2cb74ae508", game: "Theatre of Magic 1.2X" };

export const knownAdjustments: readonly KnownAdjustment[] = [
  {
    ...medievalMadness,
    name: "TROLL DIFFICULTY",
    default: "MEDIUM",
    values: ["EASY", "MEDIUM", "HARD"],
  },
  {
    ...medievalMadness,
    name: "BALLS PER GAME",
    default: "3",
    variants: ["5"],
    dependsOn: "country",
    values: ["1", "10"],
  },
  {
    ...medievalMadness,
    name: "REPLAY START",
    default: "28,000,000",
    variants: ["42,000,000"],
    dependsOn: "country",
    values: ["5,000,000", "100,000,000"],
  },
  { ...medievalMadness, name: "REPLAY BOOST", default: "AUTO", values: ["OFF", "20,000,000"] },
  {
    ...medievalMadness,
    name: "MAX. R. MADNESS E.B.",
    default: "4",
    values: ["NO EX. BALL", "UNLIMITED"],
  },
  {
    ...medievalMadness,
    name: "LEFT SLOT VALUE",
    default: "0.25",
    dependsOn: "pricing",
    values: ["0.00", "655.35"],
  },
  {
    ...medievalMadness,
    name: "GI POWER SAVER",
    default: "15 MINUTES",
    variants: ["5 MINUTES"],
    dependsOn: "country",
    values: ["OFF", "60 MINUTES"],
  },
  { ...blackRose, name: "SINKSHIP START", default: "SINK", values: ["ALL OFF", "SINK SHIP"] },
  {
    ...theatreOfMagic,
    name: "CLOCK START HOUR",
    default: "12 NOON",
    variants: ["1 PM"],
    dependsOn: "country",
    values: ["12 NOON", "3 PM"],
  },
  // One of the default values isn't one of the choices.
  {
    ...theatreOfMagic,
    name: "BUY EXTRA BALL",
    default: "1 CREDIT",
    variants: ["1/2 CRED.", "CRED./COIN"],
    dependsOn: "country",
    values: ["OFF", "1/2 CRED.", "1 CREDIT"],
  },
  {
    id: "d2369b0a86",
    game: "League Champ Shuffle Alley 1.1",
    name: "TILT WARNINGS",
    default: "3",
    variants: ["1"],
    dependsOn: "country",
    values: ["1", "10"],
  },
];
