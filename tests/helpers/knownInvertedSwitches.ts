/**
 * The switches that PinMAME turns around for a game, since they are closed
 * when nothing touches them. Compared with `src/wpc/sims/wpc` in PinMAME on 28
 * December 2026, for the games that have such a list. Six games that differ
 * in one or two switches aren't here: Creature from the Black Lagoon, Dirty
 * Harry, Doctor Who, No Good Gofers, Safe Cracker and The Champion Pub.
 */
// prettier-ignore
export const knownInvertedSwitches: ReadonlyMap<string, readonly number[]> = new Map([
  ["3922df00e7", [31, 32, 33, 34, 35, 36, 37, 41]], // MEDIEVAL MADNESS 1.0
  ["57952f3184", [31, 32, 33, 34, 35, 36, 37]], // ATTACK FROM MARS 1.1
  ["a64dd212da", []], // BLACK ROSE 4
  ["26ee970827", [25, 26, 31, 32, 33, 34, 35, 36, 67, 71, 72, 73, 74, 76]], // DEMOLITION MAN 4
  ["8d200ea30a", [51, 55]], // FUN HOUSE 9
  ["a44216c13b", []], // HARLEY-DAVIDSON 3
  ["b47ab064ff", [41, 42, 43, 44, 45, 47, 72, 73, 81, 82, 83, 84, 85, 86, 87]], // INDIANA JONES 7
  ["bd641b26e7", [31, 32, 33, 34, 35, 36, 37]], // NBA FASTBREAK 3.1
  ["1a67e5bafb", [12, 15, 41, 42, 43, 44, 45]], // ROAD SHOW 6
  ["91cdd5f4e1", [12, 31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48]], // SCARED STIFF 1.5
  ["64e9678334", [53, 54, 55, 56, 57, 84, 85]], // ADDAMS FAMILY 7
  ["9896f3034b", [31, 32, 33, 34, 35, 36, 55, 56, 57, 58]], // THEATRE OF MAGIC 1.3
  ["d7481612b1", [71, 72, 73, 74, 75, 76, 81, 82, 83, 84, 85, 86, 87]], // TWILIGHT ZONE 9.4
  ["4ef8b78777", [31, 32, 33, 34, 35, 36, 41, 42, 43, 44, 45, 51, 52, 53]], // WORLD CUP '94 2
  ["adaf6b07d2", [31, 32, 33, 34, 35, 36, 37, 41, 42, 71, 77, 78]], // CACTUS CANYON 1.3
  ["1356758fd7", [31, 32, 33, 34, 35, 36, 41, 42, 43]], // C O N G O 2.1
  ["f68bca3c21", [31, 32, 33, 34, 35, 36, 37, 41, 42, 43, 51, 52, 55, 56, 71, 72]], // CORVETTE 2.1
  ["b33baabf4f", [31, 32, 33, 34, 35, 36]], // CIRQUS VOLTAIRE 1.4
  ["d86d4564fb", [31, 32, 33, 34, 35, 36, 41, 42, 43, 44, 45, 46, 47]], // FLINTSTONES 5
  ["50d8f3e682", [41, 42, 43, 44, 45, 56, 57, 58, 61, 62, 63, 66]], // INDIANAPOLIS 500 1.1
  ["894f642611", [16, 17, 18, 31, 32, 33, 34, 35]], // JACK`BOT 1.0
  ["3b9a514144", [31, 32, 33, 34, 35, 36, 74, 75, 76, 77]], // JOHNNY MNEMONIC 1.2
  ["fbd8b37c12", [31, 32, 33, 34, 35, 36, 37, 41, 42, 43]], // JUNK YARD 1.2
  ["e24d801ed9", [31, 32, 33, 34, 35, 36, 42, 43]], // MONSTER BASH 1.0
  ["06d58f86c6", [31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 46, 47, 48]], // NO FEAR PINBALL 2.3
  ["f02518546d", [31, 32, 33, 34, 35, 36, 37, 46, 47, 48, 51, 52, 53, 54, 55, 56, 57, 81, 82, 83]], // POPEYE 5
  ["8f8b44febf", [31, 32, 33, 34, 35, 36, 37]], // ARABIAN NIGHTS 1.4
  ["97836afc23", [31, 32, 33, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 85, 86, 87, 88]], // THE SHADOW 6
  ["a265110170", [12, 25, 31, 32, 33, 34, 35, 36, 37, 41, 42, 43, 44, 47, 48]], // WHO DUNNIT 1.2
]);
