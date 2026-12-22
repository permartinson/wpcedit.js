/** What `WPCEdit.verbose` controls. The same for all ROMs, since it only affects the console. */
export const logging = { verbose: false };

export function log(message: string) {
  if (logging.verbose) {
    console.log(message);
  }
}
