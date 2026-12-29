import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/**", "coverage/**", "test-results/**"] },
  js.configs.recommended,
  { files: ["**/*.mjs", "eslint.config.js"], languageOptions: { globals: globals.node } },
  { files: ["publico/*.js"], languageOptions: { globals: globals.browser } },
];
