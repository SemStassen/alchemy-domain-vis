// Bundles the Effect UI board into one script that `render` inlines into each page.
import { defineConfig } from "vite-plus"

export default defineConfig({
  build: {
    outDir: "dist/board",
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: "src/board/main.ts",
      formats: ["iife"],
      name: "AlchemyDomainVis",
      fileName: () => "board.js"
    }
  }
})
