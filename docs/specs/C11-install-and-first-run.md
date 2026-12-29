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

- [ ] On a new computer with Node.js, it takes less than five minutes from installing to a first answer.
- [ ] With a wrong key, it says what is wrong and lets you try again.
- [ ] With a local model and the internet switched off, it still works.
- [ ] Removing it leaves your projects untouched, and says where its data is.

## To decide

- Whether it needs Node.js, or comes as one ready-made program.
- Whether users may read the built code, which decides how it is packed.
