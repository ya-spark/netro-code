# How well does it do?

`tasks/` has small projects of our own, each with a request and a check that shows whether it was done right. They cover fixing a bug, adding something, changes across files, and questions about the code.

```sh
npm run tasks -- --model ollama/qwen3.5:4b            # all of them
npm run tasks -- --model claude/claude-sonnet-5-6 redo pages   # only these
```

It says how many were right, the cost, the time and the number of steps. `--keep` puts the result in `results/`, and the next run with the same model says what changed since. With a paid model it costs money, so it runs only when somebody asks for it.

- Each task runs in a fresh copy. The check is put in after the work is done, so the assistant cannot read it.
- It runs in Auto mode. Outside the sandbox, and on Windows, only commands that run the project's tests or one of its scripts are allowed.

## Results so far

| Model | Right | When | Note |
| --- | --- | --- | --- |
| `ollama/qwen3.5:4b` | 5 of 21 | 29 December 2026 | On a computer without a graphics card, in 72 minutes |

- That run was with a version from before some fixes. In two of the tasks Ollama ran out of memory, and in two the model left code that does not run. Those four were run again with the newest version: one was right, one stopped because Ollama could not read what the model wrote, and in the other two the code ran but did not do all that was asked. That error of Ollama is now tried again, in `netro-runtime`.
- So a model this small does for questions and small changes that you check yourself. For real work, use a larger one.
- Claude, OpenAI and Gemini were not run yet. They need a key, and cost money.

## Add a task

Make a folder in `tasks/`:

| File | What it is |
| --- | --- |
| `task.json` | `kind` (`fix`, `add`, `change` or `ask`) and `request`. For a question, `answer` has patterns that all have to be in the answer. `gone` names files that the right solution deletes |
| `project/` | The project as it is at first |
| `check.test.js` | Tests that only the right solution passes. Not for a question |
| `right/` | The files of a right solution. Not for a question |

`npm test` makes sure that each check fails at first and passes with the right solution.
