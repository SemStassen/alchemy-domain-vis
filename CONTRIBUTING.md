# Contributing

Thanks for helping. Issues and pull requests are welcome; for a larger change,
open an issue first so we can agree on the shape.

## Setup

You need Node 22 or later and pnpm.

```sh
pnpm install
pnpm check      # format, lint, typecheck, build and test: what CI runs
pnpm demo       # writes docs/Bank.board.html from the Bank example
```

`pnpm build` bundles the board before anything can render it, so run it once
before rendering a wall from source.

## Layout

```
alchemy-domain-vis/
  src/
    Graph.ts       the graph a wall is drawn from, as Schemas
    Extract.ts     what a Domain.Model declares, read at runtime
    Source.ts      the `source` strategy: toLayer handlers, read with oxc
    Explore.ts     the `explore` strategy: Alchemy's Explore.report
    Render.ts      one self-contained HTML page per graph
    bin.ts         the CLI
    board/         the Effect UI app
      Layout.ts    where every sticky goes (pure)
      Camera.ts    pan and zoom (pure)
      Model.ts     the board's props, Model and messages
      Board.ts     the component
      Panel.ts     the side panel's view functions
      Viewport.ts  the mount for wheel input and the viewport's size
  test/
    fixtures/      real models from Alchemy's examples
```

## Tests

- **Strategies**: `test/Strategies.test.ts` runs each strategy over Alchemy's
  Bank example. The `explore` test goes through the CLI, because Explore follows
  less of a model under vitest's module loader than under node.
- **Layout**: `test/Layout.test.ts` checks properties every wall should have: no
  overlapping stickies, rows that stay level, left-to-right flow.
- **Board**: `test/Board.test.ts` drives the component with Effect UI's `Story`
  (messages in, Model out) and `HtmlScene` (clicks in, rendered view out).

## Changesets

A pull request that changes the published package needs a changeset:

```sh
pnpm changeset
```

Merging to `main` opens a "version packages" pull request; merging that one
publishes to npm. Every pull request also gets a preview build from
[pkg.pr.new](https://pkg.pr.new).
