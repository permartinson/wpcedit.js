import { WpcEditError } from "../../src/WPCEdit.js";

/** The code of the error that `action` throws. */
export function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    if (error instanceof WpcEditError) {
      return error.code;
    }
    throw error;
  }
  return "no error";
}
