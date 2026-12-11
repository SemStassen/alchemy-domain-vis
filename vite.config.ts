import { defineConfig } from "vite-plus"

const ignorePatterns = ["**/dist/**", "**/test/fixtures/**", "docs/**"]

export default defineConfig({
  fmt: {
    ignorePatterns,
    overrides: [{ files: ["**/*.md"], options: { printWidth: 80 } }],
    printWidth: 120,
    proseWrap: "always",
    semi: false,
    sortImports: {},
    sortPackageJson: {},
    trailingComma: "none"
  },
  lint: {
    ignorePatterns,
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    categories: { correctness: "error" },
    rules: {
      "typescript/no-import-type-side-effects": "error",
      "vite-plus/prefer-vite-plus-imports": "error"
    }
  },
  test: {
    projects: ["alchemy-domain-vis/vite.config.ts"]
  }
})
