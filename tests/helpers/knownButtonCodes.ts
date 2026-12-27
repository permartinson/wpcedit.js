import type { ButtonCodeForm } from "../../src/WPCEdit.js";

/**
 * The button codes of each game, by the first 10 characters of the ROM's
 * SHA-1. One version of each game was tried in WPC-EMU: every code was entered
 * with the buttons, and the game came to the place in its code that belongs
 * to it. The exception is 0-0-0 in Congo, which couldn't be entered. The known
 * games that aren't here have no codes that the library can find.
 */
type Row = [id: string, game: string, form: ButtonCodeForm, codes: string];

// prettier-ignore
const rows: Row[] = [
  ["57952f3184", "Attack from Mars 1.1", "pointers", "2-18-5 12-6-19 1-2-3 18-3-6"],
  ["a64dd212da", "Black Rose L-4", "compares", "3-15-23"],
  ["b33baabf4f", "Cirqus Voltaire 1.4", "pointers", "20-15-4-4 6-18-14 3-10-19 13-15-15 7-7-3 10-1-2 16-1-2 2-7-4-8 2-1-10 9-9-9-9 7-11 8-2-4 14-5-15-14 18-3-19 1-6-2"],
  ["1356758fd7", "Congo 2.1", "pointers", "0-0-0 2-1-7 5-6-8 20-15-25 23-1-7 1-2-3 1-14-1 8-7-6 1-18-7"],
  ["f68bca3c21", "Corvette 2.1", "pointers", "7-1-7 20-23-21 23-1-7 1-2-3 5-16-12 13-1-1 12-5-19"],
  ["26ee970827", "Demolition Man LX-4", "pointers", "5-1-5 4-5-14 23-1-7 1-2-3 15-8-3"],
  ["68f08120fb", "Dirty Harry LX-2", "pointers", "3-10-19 2-9-12 23-1-7 1-2-3 4-3-2"],
  ["50d8f3e682", "Indianapolis 500 1.1R", "rows", "5-18-18 3-12-4 19-9-14 5-5-2 13-1-2 13-1-7 3-10-19"],
  ["894f642611", "Jack-Bot 1.0R", "pointers", "1-2-3 23-26-25 16-13-12 2-2-2 20-5-24 10-10-10 1-7-11"],
  ["3b9a514144", "Johnny Mnemonic 1.2R", "pointers", "7-1-7 20-23-21 23-1-7 1-2-3 10-15-14 12-5-19 20-13-11 9-13-12 1-3-5 4-1-20"],
  ["fbd8b37c12", "Junk Yard 1.2", "digits", "0-5-1-6 1-1-6-5 1-2-3-4 1-2-3-5 1-4-7-7 2-1-3-5 3-3-3-3 5-5-2-9 6-2-9-7 6-9-6-9 7-5-3-0 7-7-7-7 8-5-5-6 9-2-2-3 9-6-7-5"],
  ["733740645f", "Junk Yard, prototype 0.3", "digits", "0-5-1-6 1-1-6-5 1-2-3-4 1-2-3-5 1-4-7-7 2-1-3-5 3-3-3-3 6-9-6-9 7-7-7-7 8-5-5-6 9-2-2-3"],
  ["d2369b0a86", "League Champ Shuffle Alley 1.1", "compares", "7-1-4"],
  ["3922df00e7", "Medieval Madness 1.0", "pointers", "2-18-5 12-6-19 1-2-3 18-3-6 6-13-3"],
  ["92cbe21802", "Medieval Madness 1.09", "pointers", "2-18-5 12-6-19 1-2-3 18-3-6 6-13-3"],
  ["694cbb1154", "Medieval Madness 1.09B", "pointers", "2-18-5 12-6-19 1-2-3 18-3-6 6-13-3"],
  ["fc01855c13", "Medieval Madness 1.09C", "pointers", "2-18-5 12-6-19 1-2-3 18-3-6 6-13-3"],
  ["e24d801ed9", "Monster Bash 1.0", "pointers", "7-1-7 12-6-19 1-2-3 1-6-4 6-13-3 11-5-6"],
  ["bd641b26e7", "NBA Fastbreak 3.1", "pointers", "7-1-7 23-1-7 5-1-5 4-1-20 19-20-17 14-2-1 10-14-21 14-5-20"],
  ["06d58f86c6", "No Fear: Dangerous Sports 2.3X", "digits", "0-3-2-4 0-5-1-6 1-1-6-5 1-2-3-4 1-2-3-5 1-8-9-0 2-1-3-5 2-5-9-4 3-3-3-3 4-9-0-7 5-5-2-9 5-9-4-9 6-9-6-9 1-4-7-7 8-5-5-6 8-6-4-2 9-2-2-3 9-0-8-9 5-2-3-4"],
  ["06d58f86c6", "No Fear: Dangerous Sports 2.3X", "pointers", "16-13-12 1-2-3"],
  ["ce7ba5a6d3", "No Good Gofers 1.3", "pointers", "1-2-3 12-14-11 3-3-3 19-16-19 3-8-1 18-7-16 16-13-12 1-13-25 1-19-18 22-10-16"],
  ["1a67e5bafb", "Red & Ted's Road Show L-6", "digits", "0-5-1-6 0-6-7-3 1-1-6-5 1-1-6-7 1-2-3-4 1-2-3-5 1-8-9-0 2-1-3-5 2-5-9-4 2-6-1-4 3-3-3-3 3-3-9-1 0-2-4-8 4-9-0-7 5-9-4-9 6-9-6-9 1-4-7-7 8-1-1-8 8-1-4-8 8-5-5-6 9-2-2-3"],
  ["1a67e5bafb", "Red & Ted's Road Show L-6", "pointers", "5-1-5 4-4-19 16-13-12 1-2-3 15-8-3 3-0-2"],
  ["2925eb1113", "Safe Cracker 1.8G", "pointers", "13-1-20 16-13-12 1-2-3 1-3-5 3-15-23 1-18-7 1-4-7"],
  ["91cdd5f4e1", "Scared Stiff 1.5", "pointers", "5-18-18-15-18-19 5-6-3-7-7-7-1 6-18-14 13-15-15 3-10-19 2-4-1-25 3-15-23 19-20-9-6-6 20-8-18-5-5 13-1-2 18-5-19-9 5-5-5 8-8-8 7-7-7 2-1-20-19"],
  ["12d1c72cd6", "Star Trek: The Next Generation LX-7", "digits", "0-5-1-6 0-6-7-3 1-1-6-5 1-1-6-7 1-8-9-0 2-1-3-5 2-5-9-4 2-6-1-4 3-3-3-3 3-3-9-1 0-2-4-8 4-9-0-7 5-9-4-9 6-9-6-9 1-4-7-7 8-1-1-8 8-1-4-8 8-5-5-6 9-0-8-9 9-2-2-3 9-8-7-6"],
  ["f8b083adcb", "Strike Master Shuffle Alley L-4", "compares", "13-1-2 7-14-20"],
  ["8f8b44febf", "Tales of the Arabian Nights 1.4", "pointers", "1-2-3 16-13-12 3-3-3 23-26-25 22-15-12 1-1-1 2-2-2 2-3-13 12-20-3 20-10-19 15-2-5 20-5-24 4-10-15"],
  ["830c1a7eab", "Terminator 2: Judgment Day L-8", "digits", "3-3-3-3 7-1-4-7 0-5-6-7 1-1-6-5"],
  ["6906e9c215", "The Addams Family Gold LA-3", "compares", "13-1-2 7-14-20 12-5-4"],
  ["d643506db1", "The Addams Family L-5", "compares", "13-1-2 7-14-20"],
  ["64e9678334", "The Addams Family L-7", "compares", "13-1-2 7-14-20"],
  ["6784bd5116", "The Champion Pub 1.6", "digits", "0-5-1-6 1-1-6-5 1-2-3-4 1-2-3-5 1-4-7-7 2-1-3-5 3-3-3-3 5-5-2-9 6-2-9-7 6-9-6-9 7-5-3-0 7-7-7-7 8-5-5-6 9-2-2-3 9-6-7-5 0-1-9-7"],
  ["c87c36a232", "The Getaway: High Speed II L-5", "digits", "3-3-3-3 7-1-4-7 0-5-6-7 1-1-6-5"],
  ["37c01f8c6e", "The Shadow LA-2", "rows", "13-1-2-18-5 5-18-18-15-18 13-1-2-0-0 5-25-4-9-5 3-15-23-19-0 13-1-18-11-0 2-18-9-1-14 19-20-1-3-25 3-1-18-12-0 19-15-14-0-0 2-2-2-2-10 2-9-2-0-0"],
  ["97836afc23", "The Shadow LH-6", "rows", "5-18-18-15-18 13-1-2-0-0 5-25-4-9-5 3-15-23-19-0 13-1-18-11-0 2-18-9-1-14 19-20-1-3-25 3-1-18-12-0 19-15-14-0-0 2-2-2-2-10 2-9-2-0-0 12-15-14-5-0"],
  ["d7481612b1", "Twilight Zone 9.4H", "pointers", "5-1-5 12-5-4 16-13-12 1-2-3 15-8-3"],
  ["d09376dd6d", "Twilight Zone L-5", "pointers", "5-1-5 12-5-4 16-13-12 1-2-3 15-8-3"],
  ["b4eda04221", "White Water L-5", "compares", "13-1-2 3-15-23"],
  ["1554dd497d", "White Water LA-2", "compares", "13-1-2 3-15-23"],
  ["a265110170", "WHO dunnit 1.2", "digits", "0-5-1-6 1-1-6-5 1-2-3-4 1-2-3-5 1-4-7-7 2-1-3-5 3-3-3-3 6-9-6-9 7-7-7-7 8-5-5-6 9-2-2-3"],
  ["4ef8b78777", "World Cup Soccer LX-2", "pointers", "13-1-20 12-5-4 16-13-12 1-2-3 16-15-16 19-1-3 22-12-11"],
];

/** The codes of a ROM, as "pointers 1-2-3". */
export function knownButtonCodes(romId: string): string[] {
  return rows
    .filter(([id]) => id === romId)
    .flatMap(([, , form, codes]) => codes.split(" ").map((code) => `${form} ${code}`));
}
