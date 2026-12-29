# How well does it do?

`tasks/` has small projects of our own, each with a request and a check that shows whether it was done right. They cover fixing a bug, adding something, changes across files, and questions about the code.

```sh
npm run tasks -- --model ollama/qwen3.5:4b            # all of them
npm run tasks -- --model claude/claude-sonnet-5-6 redo pages   # only these
```

It says how many were right, the cost, the time and the number of steps. `--keep` puts the result in `results/`, and the next run with the same model says what changed since. With a paid model it costs money, so it runs only when somebody asks for it.

- Each task runs in a fresh copy. The check is put in after the work is done, so the assistant cannot read it.
- Changes to files are allowed. The only commands allowed are those that run the project's tests or one of its scripts, because there is no sandbox yet (C12).

## Add a task

Make a folder in `tasks/`:

| File | What it is |
| --- | --- |
| `task.json` | `kind` (`fix`, `add`, `change` or `ask`) and `request`. For a question, `answer` has patterns that all have to be in the answer. `gone` names files that the right solution deletes |
| `project/` | The project as it is at first |
| `check.test.js` | Tests that only the right solution passes. Not for a question |
| `right/` | The files of a right solution. Not for a question |

`npm test` makes sure that each check fails at first and passes with the right solution.
