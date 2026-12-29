# C02. Coding test set

We can measure how well Netro Code does, with any AI model.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C01

## What it does

- About 20 small tasks to start with, each a tiny project with a request and tests that show whether it was done right. They cover fixing a bug, adding a feature, renaming across files, and answering a question about the code.
- One command runs all or some of them with a chosen model, and reports how many were right, the cost, the time and the number of steps.
- Each task runs in a fresh copy, so runs do not affect each other.
- Results are kept, so that two versions of Netro Code can be compared.
- The tasks are our own, so that no model has seen them.
- It runs when we ask for it, not on every pull request, because it costs money.

## Done when

- [x] The same command runs with Claude and with a local model in Ollama.
- [x] A deliberately broken change fails its task.
- [ ] Each model that setup suggests has a published result.

## How it is built

[docs/TASKS.md](../TASKS.md) says how to run it and how to add a task. Runs with Claude, OpenAI and Gemini need a key, and cost money, so their results come once Yaseen gives one.
