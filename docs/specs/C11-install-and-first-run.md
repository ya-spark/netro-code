# C11. Install and first run

Someone new can install Netro Code and make their first change.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C06

## What it does

- One command installs it, on Linux, Mac and Windows.
- The first run asks for one thing: an AI key, or a model on your own computer. It suggests a model for each, from the results of C02.
- If NetroBot is installed, it offers to copy the AI keys, and copies nothing without a yes.
- Keys are kept encrypted, and are never shown to the AI model.
- It says when an update is ready, and never updates by itself.
- It collects no usage data.

## Done when

- [x] On a new computer with Node.js, it takes less than five minutes from installing to a first answer.
- [x] With a wrong key, it says what is wrong and lets you try again.
- [x] With a local model and the internet switched off, it still works.
- [x] Removing it leaves your projects untouched, and says where its data is.

## Decided

- **It needs Node.js 24, and comes as one npm package.** That is one command on Linux, Mac and Windows. A program without Node.js is about 100 MB larger and has to be signed for each system. It can come later without changing anything else.

## For Yaseen to decide before it is published

- Whether users may read the built code. In the package it is made small, which makes it hard to read but not secret.
- Free or paid, and whether the name is free to use.

## How it is built

- `scripts/pack.mjs` puts everything into one file of about 4 MB for `npm install`, with the libraries at the versions that were tested. Their licences are in `LIBRARIES.txt`. Every pull request installs it on Linux and Windows, and tries it.
- `src/code/setup.ts` keeps the keys and the usual model for all projects, encrypted with a key in a file of its own. `/setup` opens the first questions again, and `/model` changes the model of one project.
- The first run shows the model that the runtime suggests for each provider. The results of C02 decide that, once there are some.
- `src/code/netrobot.ts` reads the keys of NetroBot, only after a yes.
- `src/code/update.ts` asks npm for the newest version, at most once a day. It does nothing until the package is published. `NETRO_CODE_NO_UPDATE_CHECK` turns it off.
- Tried on Linux: installing took a second, OpenAI refused a wrong key and it asked again, and a local model was found and used. A right key of a paid provider has not been tried.
