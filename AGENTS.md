# Agents

Guidance for coding agents working in this repository.

- Run `pnpm check` before you finish: it formats, lints, typechecks, builds and
  tests. A change isn't done while it fails.
- The board is an Effect UI app (`effect/ui`, `effect/ui/html`,
  `effect/ui/kit`). Read `node_modules/effect/ai-docs/src/90_ui/` before
  changing it. Keep `update` and `view` pure: anything that needs the DOM is a
  Mount (`board/Viewport.ts`) or an `HtmlCommand`.
- Put geometry in `board/Layout.ts` and `board/Camera.ts` as pure functions, and
  test it there, not through the component.
- Test the component with `Story` for logic and `HtmlScene` for what the user
  sees. Import `it` from `@effect/vitest` and `describe` from `vite-plus/test`.
- `test/fixtures` are copied from Alchemy's examples. Don't edit them; add new
  fixtures beside them with a note in `test/fixtures/README.md`.
- Name messages as facts in the past tense (`ClickedSticky`, `ResizedViewport`),
  as Effect UI's guides do.
- Add a changeset for any change to the published package.
