import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", "dist/", "storage/", "uploads/", "test-tmp/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.js", "tests/**/*.js", "scripts/**/*.js", "eslint.config.js"],
    languageOptions: { globals: globals.node }
  },
  {
    files: ["public/src/**/*.js"],
    // api() is defined by the classic public/app.js script and shared with the modules.
    languageOptions: { globals: { ...globals.browser, api: "readonly" } }
  },
  {
    files: ["public/app.js"],
    languageOptions: { sourceType: "script", globals: { ...globals.browser } }
  },
  {
    files: ["electron/**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: globals.node }
  },
  {
    rules: {
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }
      ]
    }
  }
];
