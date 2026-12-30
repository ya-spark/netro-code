# Netro Code

A coding assistant that works in your own code, from the terminal or inside VS Code. It is part of Netro, and shares its runtime, AI models and gateway.

**The first version is being built.** The [queue](QUEUE.md) says what is there so far.

## Install

You need [Node.js](https://nodejs.org) 24 or newer. It is not on npm yet, so make the file that npm installs first:

```sh
npm ci
npm run package
npm install --global ./build/netro-0.1.0.tgz
```

Then go to a project of yours, and start it:

```sh
netro code
```

The first time, it asks for one thing: a key for Claude, OpenAI, Gemini or AWS Bedrock, or a model on your own computer with [Ollama](https://ollama.com), which is free and works without the internet. It also finds a key in `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` or `AWS_BEARER_TOKEN_BEDROCK`. For AWS Bedrock, `netro code --setup` can also use the access key in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, and `AWS_SESSION_TOKEN` if you have one, with the region in `AWS_REGION`. Those are read each time and never saved. It offers the Claude and Llama models there. If NetroBot is on the same computer, it offers to copy its keys.

It asks before it changes a file or runs a command. `/plan` makes it only read. `/auto` lets it work on its own in the project, and `/review` goes through what it changed. `/undo` goes back. `/github` lets it open pull requests and read issues. `/servers` adds tools from MCP servers. `/help` shows the rest.

In a script it does one task and ends: `netro code --mode auto --json "Fix the failing test"`. `netro code --help` has the rest.

On Linux and Mac, commands run in a sandbox: they change files only in the project, and reach only the places that libraries come from. They can read your git repo but not change it, and cannot read the usual places for keys and passwords in your home folder. On a Mac nobody has tried the sandbox yet. On Linux it needs two programs: `sudo apt-get install bubblewrap socat`. On Windows there is no sandbox yet, and you see each command first.

**What it uses.** The tokens and the estimated cost of a chat are always in sight, and `/usage` adds today and the whole project, for each AI model. In VS Code, a click on it opens a window with a chart, and filters for the time, the AI model and the chat. The bill of your AI provider is what counts.

**What it keeps.** Everything is in `.netro-code` in your home folder: chats, memory, rules, copies of files from before each change, and your keys, encrypted. Nothing is written into your projects, and no usage data is collected.

**Remove it.** `npm uninstall --global netro`, and delete `.netro-code` in your home folder. Your projects stay as they are.

## In an editor

For VS Code there is an extension. `npm run vscode` puts it into `build/netro-code.vsix`, and this installs it: `code --install-extension build/netro-code.vsix`. Then open Netro Code in the bar at the side.

Other editors that speak the [Agent Client Protocol](https://agentclientprotocol.com) can use it, such as Zed and the JetBrains editors. Set it up once with `netro code` in a terminal, and then add it. In Zed, that is in `settings.json`:

```json
{
  "agent_servers": {
    "Netro Code": { "type": "custom", "command": "netro", "args": ["code", "--acp"] }
  }
}
```

## In NetroBot

[NetroBot](https://github.com/ya-spark/netrobot) on the same computer finds it by itself. **Code** in its menu shows your projects and chats, and lets you ask for changes and allow them there. Its agents can also give Netro Code a task, once you add **Netro Code** to their gateway.

## Work on it

`npm run check` builds it, and runs the lint rules and tests. The tests use a pretend AI model, so they cost nothing.

The runtime comes from [`netro-runtime`](https://github.com/ya-spark/netro-runtime). Its packages are in `vendor/` until they are on npm. To bring in the newest: `node scripts/update-runtime.mjs <folder of netro-runtime>`.

## Read more

- [Vision](docs/VISION.md): what Netro Code is and who it is for
- [Plan](docs/PLAN.md): how it is built, what it gets from the shared runtime, and what is still open
- [Tasks](docs/TASKS.md): how to measure how well it does with an AI model
- [Queue](QUEUE.md): the work, in order, with a spec for each item of the first version

Copyright (c) 2026 Yaseen M. All rights reserved.
