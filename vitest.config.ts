import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Next impose jsx: "preserve" dans tsconfig.json. Vitest doit au contraire
  // transformer le JSX pour pouvoir analyser aussi les fichiers TSX non testés.
  oxc: {
    jsx: { runtime: "automatic" },
  },
  test: {
    coverage: {
      provider: "v8",
      // Vitest 4 n'a plus l'option `all` : include étend aussi le rapport
      // aux fichiers applicatifs qu'aucun test ne charge encore.
      include: ["src/**/*.{ts,tsx}", "scripts/**/*.mjs"],
      exclude: [
        "src/**/*.test.ts",
        "src/**/*.test.tsx",
        "src/**/*.d.ts",
        "scripts/**/*.test.mjs",
      ],
      reporter: ["text", "lcov"],
      reportsDirectory: "coverage",
    },
  },
});
