# Netro Code

A coding assistant that works in your own code, from the terminal or inside VS Code. It is part of Netro, and shares its runtime, AI models and gateway.

**The first version is being built.** The [queue](QUEUE.md) says what is there so far.

## Try it

You need Node.js 24 or newer.

```sh
npm ci
npm run build
cd <a project of yours>
node <folder of netro-code>/bin/netro.js code --model ollama/qwen3.5:4b
```

This opens a chat in the terminal. It asks before it changes a file or runs a command, `/plan` makes it only read, and `/undo` goes back. `/help` shows the rest.

The key of another AI model comes from `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`. Netro Code keeps its data in `.netro-code` in your home folder.

## Work on it

`npm run check` builds it, and runs the lint rules and tests. The tests use a pretend AI model, so they cost nothing.

The runtime comes from [`netro-runtime`](https://github.com/ya-spark/netro-runtime). Its packages are in `vendor/` until they are on npm. To bring in the newest: `node scripts/update-runtime.mjs <folder of netro-runtime>`.

## Read more

- [Vision](docs/VISION.md): what Netro Code is and who it is for
- [Plan](docs/PLAN.md): how it is built, what it gets from the shared runtime, and what is still open
- [Tasks](docs/TASKS.md): how to measure how well it does with an AI model
- [Queue](QUEUE.md): the work, in order, with a spec for each item of the first version

Copyright (c) 2026 Yaseen M. All rights reserved.
