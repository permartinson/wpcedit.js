/**
 * What the library finds in each ROM it has been tested with, by the first
 * 10 characters of the ROM's SHA-1 (as the names of the snapshot files).
 * Every number is checked, so that a game doesn't lose its images or fonts
 * without a test that fails.
 */
interface KnownRom {
  readonly game: string;
  /** Undefined for the games that have a segment display and no graphics. */
  readonly counts: Counts | undefined;
}

export interface Counts {
  readonly fontTables: number;
  readonly glyphs: number;
  readonly fullFrames: number;
  readonly languages: number;
  readonly strings: number;
}

const noGraphics = undefined;

type Row = [id: string, game: string, counts: [number, number, number, number, number] | undefined];

// prettier-ignore
const rows: Row[] = [
  // font tables, glyphs, full frame images, languages, strings
  ["57952f3184", "Attack from Mars 1.1", [45, 1587, 1181, 4, 6945]],
  ["a64dd212da", "Black Rose L-4", [22, 681, 336, 3, 3891]],
  ["fdd25368f6", "Bram Stoker's Dracula L-1", [30, 1453, 959, 3, 4239]],
  ["b18c4e2cc9", "Cactus Canyon 1.2", [22, 1018, 1453, 4, 6504]],
  ["adaf6b07d2", "Cactus Canyon 1.3", [22, 1018, 1453, 4, 6504]],
  ["b33baabf4f", "Cirqus Voltaire 1.4", [56, 2081, 1694, 4, 7458]],
  ["1356758fd7", "Congo 2.1", [54, 1694, 936, 4, 7013]],
  ["f68bca3c21", "Corvette 2.1", [46, 1066, 1179, 4, 7185]],
  ["a5dcc1ebed", "Creature from the Black Lagoon L-4", [26, 653, 722, 3, 4038]],
  ["26ee970827", "Demolition Man LX-4", [32, 923, 1332, 4, 6532]],
  ["68f08120fb", "Dirty Harry LX-2", [38, 1132, 1288, 4, 6966]],
  ["e1f703a03f", "Doctor Who L-2", [42, 1366, 652, 3, 4749]],
  ["ab323980b9", "Fish Tales L-5", [69, 1554, 806, 3, 3759]],
  ["8d200ea30a", "Funhouse L-9", noGraphics],
  ["29c4f4ac2a", "Gilligan's Island L-9", [21, 547, 294, 3, 3450]],
  ["a44216c13b", "Harley-Davidson L-3", noGraphics],
  ["0088155a25", "Hurricane L-2", [29, 716, 512, 3, 3498]],
  ["b47ab064ff", "Indiana Jones: The Pinball Adventure L-7", [22, 722, 1257, 3, 4311]],
  ["50d8f3e682", "Indianapolis 500 1.1R", [43, 1179, 1214, 4, 6668]],
  ["894f642611", "Jack-Bot 1.0R", [58, 1413, 1114, 4, 6980]],
  ["3b9a514144", "Johnny Mnemonic 1.2R", [51, 1444, 1283, 4, 6870]],
  ["e487e9ff78", "Judge Dredd L-7", [29, 673, 1606, 4, 5412]],
  ["fbd8b37c12", "Junk Yard 1.2", [65, 1726, 910, 4, 6960]],
  ["733740645f", "Junk Yard, prototype 0.3", [71, 1785, 917, 4, 6824]],
  ["d2369b0a86", "League Champ Shuffle Alley 1.1", [13, 488, 297, 3, 2715]],
  ["3922df00e7", "Medieval Madness 1.0", [42, 1436, 909, 4, 7482]],
  ["92cbe21802", "Medieval Madness 1.09", [42, 1436, 909, 4, 7502]],
  ["539fb0c4ca", "Medieval Madness, prototype 0.50", [40, 1458, 890, 4, 7028]],
  ["e24d801ed9", "Monster Bash 1.0", [38, 1522, 1891, 4, 7928]],
  ["bd641b26e7", "NBA Fastbreak 3.1", [47, 1523, 1647, 4, 7140]],
  ["06d58f86c6", "No Fear: Dangerous Sports 2.3X", [58, 1178, 1373, 4, 6840]],
  ["ce7ba5a6d3", "No Good Gofers 1.3", [44, 1189, 1291, 4, 7008]],
  ["f02518546d", "Popeye Saves the Earth LX-5", [65, 1311, 1197, 4, 5340]],
  ["1a67e5bafb", "Red & Ted's Road Show L-6", [39, 1358, 912, 4, 7768]],
  ["2925eb1113", "Safe Cracker 1.8G", [38, 1226, 1458, 4, 8144]],
  ["91cdd5f4e1", "Scared Stiff 1.5", [51, 1731, 1130, 4, 7021]],
  ["90094d207d", "Slugfest L-1", [71, 1837, 211, 3, 4425]],
  ["12d1c72cd6", "Star Trek: The Next Generation LX-7", [63, 1784, 1418, 3, 4938]],
  ["f8b083adcb", "Strike Master Shuffle Alley L-4", [13, 488, 317, 3, 3051]],
  ["8f8b44febf", "Tales of the Arabian Nights 1.4", [49, 2153, 1408, 4, 6903]],
  ["830c1a7eab", "Terminator 2: Judgment Day L-8", [56, 1156, 182, 3, 3927]],
  ["6906e9c215", "The Addams Family Gold LA-3", [39, 982, 437, 3, 4623]],
  ["d643506db1", "The Addams Family L-5", [38, 962, 151, 3, 4149]],
  ["64e9678334", "The Addams Family L-7", [38, 962, 151, 3, 4134]],
  ["6784bd5116", "The Champion Pub 1.6", [35, 1547, 969, 4, 7860]],
  ["d86d4564fb", "The Flintstones LX-5", [25, 621, 1419, 4, 5748]],
  ["c87c36a232", "The Getaway: High Speed II L-5", [38, 781, 386, 3, 3924]],
  ["36e8957b39", "The Machine: Bride of Pin-Bot L-7", noGraphics],
  ["d40e7010ca", "The Party Zone F-4", [22, 563, 241, 3, 3315]],
  ["37c01f8c6e", "The Shadow LA-2", [43, 1215, 1080, 4, 6856]],
  ["97836afc23", "The Shadow LH-6", [43, 1215, 1080, 4, 6884]],
  ["2cb74ae508", "Theatre of Magic 1.2X", [29, 682, 1460, 4, 6340]],
  ["9896f3034b", "Theatre of Magic 1.3X", [29, 682, 1460, 4, 6360]],
  ["d7481612b1", "Twilight Zone 9.4H", [30, 976, 1211, 3, 5801]],
  ["d09376dd6d", "Twilight Zone L-5", [30, 976, 1213, 3, 5138]],
  ["a265110170", "WHO dunnit 1.2", [45, 1657, 1400, 4, 7784]],
  ["b4eda04221", "White Water L-5", [32, 974, 856, 3, 3762]],
  ["1554dd497d", "White Water LA-2", [32, 974, 856, 3, 3741]],
  ["4ef8b78777", "World Cup Soccer LX-2", [42, 1019, 1487, 4, 6800]],
];

export const knownRoms: ReadonlyMap<string, KnownRom> = new Map(
  rows.map(([id, game, counts]) => {
    if (counts === undefined) {
      return [id, { game, counts }];
    }
    const [fontTables, glyphs, fullFrames, languages, strings] = counts;
    return [id, { game, counts: { fontTables, glyphs, fullFrames, languages, strings } }];
  }),
);
