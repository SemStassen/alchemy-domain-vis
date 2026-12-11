# alchemy-domain-vis

See an [Alchemy Domain](https://alchemy.run/domain) model as an event storming
wall: commands, aggregates, events, policies, sagas and read models as sticky
notes on an infinite canvas.

```sh
npx alchemy-domain-vis src/Bank.model.ts --open
```

![Alchemy's Bank example](https://raw.githubusercontent.com/SemStassen/alchemy-domain-vis/main/docs/screenshot.png)

## CLI

```
alchemy-domain-vis <model-file> [options]

  -o, --out <file>      Where to write the board         (default: <Model>.board.html)
      --json <file>     Also write the graph as JSON
  -e, --export <name>   Which exported Domain.Model      (default: the first one)
  -a, --api <file>      A file that exports Apis; repeatable
                        (default: every *.api.ts next to or under the model file)
  -x, --explore         Also run Alchemy's Explore: arrows it sees and playable stories
      --depth <n>       Caller commands per Explore sequence  (default: 2)
      --no-source       Don't read toLayer handlers
      --no-editor-links Show file paths without vscode:// links (for boards you host)
      --open            Open the board when it's written
```

`--explore` needs `@effect/platform-node` installed next to
`@alchemy.run/domain`.

## Library

```ts
import { board } from "alchemy-domain-vis"

import { Bank } from "./src/Bank.model.ts"
import { CustomerApi } from "./src/CustomerApi.api.ts"

const { graph, html } = await board(Bank, {
  source: "./src/Bank.model.ts",
  apis: [CustomerApi],
  strategies: ["source", "explore"]
})
```

`graph` is plain JSON (`nodes`, `edges` with the `origins` that found them, and
`stories`), so you can diff it in CI or draw it some other way. `extract`,
`readSource`, `explore` and `render` are exported too, to run one step at a
time.

## How it works

The [repository README](https://github.com/SemStassen/alchemy-domain-vis#readme)
explains what each sticky means and how the `source` and `explore` strategies
find what policies and sagas do.

## License

Apache-2.0
