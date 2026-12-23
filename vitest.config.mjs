import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Many tests go through a whole ROM, which is slow on a busy computer
    testTimeout: 30_000,
  },
});
