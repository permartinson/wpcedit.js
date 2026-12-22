/** A number in hexadecimal, for messages: 0x1A2B. */
export function hex(value: number): string {
  return "0x" + value.toString(16).toUpperCase();
}
