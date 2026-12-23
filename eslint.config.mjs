import { defineConfig } from "eslint/config";
import globals from "globals";
import js from "@eslint/js";

export default defineConfig([
  { ignores: ["node_modules/"] },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.audioWorklet,
        Log: "readonly",
        Module: "readonly",
        config: "readonly",
        // Loaded by MMM-OutfitCoach.js through getScripts() (vad.js and intent.js).
        OutfitCoachVad: "readonly",
        OutfitCoachIntent: "readonly"
      },
      sourceType: "commonjs"
    }
  },
  {
    files: ["**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      globals: {
        ...globals.node
      },
      sourceType: "module"
    }
  }
]);
