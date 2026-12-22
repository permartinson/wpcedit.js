// @ts-check
import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "roms/", "coverage/"] },
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended, prettier],
    rules: {
      "prefer-const": "error",
      "no-case-declarations": "error",
      "no-empty": "error",

      // Warnings while the code is being cleaned up. A rule becomes an error
      // when it has no warnings left.
      "no-fallthrough": "warn",
      "no-useless-assignment": "warn",
      "@typescript-eslint/no-unused-vars": "warn",
      "@typescript-eslint/no-namespace": "warn",
      eqeqeq: "warn",

      // Naming standard for the project.
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "default", format: ["camelCase"], leadingUnderscore: "allow" },
        { selector: "import", format: ["camelCase", "PascalCase"] },
        {
          selector: "variable",
          modifiers: ["const", "global"],
          format: ["camelCase", "UPPER_CASE"],
        },
        // Constants may also be PascalCase, for example WPC.DmdRows
        {
          selector: "variable",
          modifiers: ["const", "exported"],
          format: ["camelCase", "UPPER_CASE", "PascalCase"],
        },
        { selector: "typeLike", format: ["PascalCase"] },
        { selector: "enumMember", format: ["PascalCase"] },
        { selector: "objectLiteralProperty", modifiers: ["requiresQuotes"], format: null },
      ],
    },
  },
  {
    // Short functions and files that are about one thing.
    files: ["src/**/*.ts"],
    rules: {
      "max-lines-per-function": ["warn", { max: 50, skipBlankLines: true, skipComments: true }],
      "max-lines": ["warn", { max: 400, skipBlankLines: true, skipComments: true }],
      complexity: ["warn", 15],
      "max-depth": ["warn", 4],
      "@typescript-eslint/no-non-null-assertion": "warn",
    },
  },
);
