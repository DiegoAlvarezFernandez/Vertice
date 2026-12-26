import js from "@eslint/js";
import babelParser from "@babel/eslint-parser";
import globals from "globals";

/**
 * ESLint flat config compatible with TypeScript 7 (`typescript: ^7.0.2`).
 * Note: `typescript-eslint@8.77.0` currently restricts peerDependencies to `typescript <6.1.0`,
 * so we use `@babel/eslint-parser` with `@babel/preset-typescript` + `@babel/preset-react`
 * for parsing JS/TS/JSX/TSX, while `tsc --noEmit` enforces full static type-checking.
 */
export default [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      ".aistudio/**",
      ".vertice-data/**",
      ".torremente-data/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx}"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        sourceType: "module",
        ecmaVersion: "latest",
        babelOptions: {
          presets: [
            "@babel/preset-typescript",
            ["@babel/preset-react", { runtime: "automatic" }],
          ],
        },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2022,
      },
    },
    rules: {
      // Static types and undefined identifier checks are strictly verified by `tsc --noEmit`.
      "no-undef": "off",
      // Disable base no-unused-vars because Babel parser doesn't track TS type-only usages.
      "no-unused-vars": "off",
      "no-redeclare": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-useless-escape": "warn",
      "no-control-regex": "off",
      "prefer-const": "warn",
      eqeqeq: ["warn", "smart"],
    },
  },
];
