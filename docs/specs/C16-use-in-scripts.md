# C16. Use in scripts

A script, or a check on a server, can give Netro Code a task and use what comes out.

- **Step:** 2. Everyday use
- **Repo:** `netro-code`
- **Needs:** C09, C13

## What it does

- Without a terminal, or with `--print`, it does one task, prints the answer and ends.
- `--json` prints the outcome instead: the answer, the changed files, what it was not allowed to do, the cost and the chat.
- `--mode auto` lets it work on its own in the project. What needs a yes is not done, and the assistant hears that and goes on with the rest. Without it a script is in Ask mode, and stops at the first thing that needs a yes. The mode that you set on the screen does not count here.
- `--max-steps` and `--max-cost` limit this one task.
- `-` takes more text from another program: `git diff | netro code "Review this" -`.
- It ends with 0 if it is done, 1 if something went wrong, and 2 if it needs you.
- `--chat` goes on in the chat of an earlier outcome.

## Done when

- [x] Nothing that needs a yes is done, in every mode.
- [x] A script can tell from the exit code whether it is done, needs a person or failed.
- [x] The JSON is all that is written to the output.
- [x] Stopping the script stops the work.

## How it is built

- `src/code/ask.ts` does the task and makes the outcome. `src/code/main.ts` reads the words and prints it.
- Text from another program is only read with `-`, because on some servers the input never ends.
- Names in the JSON can be added later, but those that are there stay.
