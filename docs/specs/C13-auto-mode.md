# C13. Auto mode

Netro Code works on its own inside your project, and shows you everything at the end.

- **Step:** 2. Everyday use
- **Repo:** `netro-code`
- **Needs:** C04, C08, C09, C12

## What it does

- In Auto mode it changes files in the project and runs commands in the sandbox without asking.
- It still asks before a command outside the sandbox, a commit, and anything with a file that usually holds passwords. Where there is no sandbox, it asks before each command that no rule allows.
- A "deny always" rule counts in Auto mode too.
- When it is done, it lists the files it changed. `/review` goes through them. You keep or put back each file, or each part of one, and the assistant is told what you put back.
- In every mode, a task stops to ask after 50 steps or $2, whichever comes first. You can carry on, which gives it as much again. `/limits` changes both for a project.
- `/auto` sets it, and so does Shift and Tab. `/go auto` starts a plan in it.

## Done when

- [x] A change and a command in the sandbox happen without a question, and a command outside waits for one.
- [x] Text in a file that asks for Auto mode does not set it.
- [x] A task that reaches its limit on cost stops before the next call to the model, and can be carried on.
- [x] Putting back one part at the end leaves the rest, is told to the assistant, and can be undone.
- [x] A file that the user edited in the meantime is not overwritten.

## How it is built

- The runtime still asks about everything. In Auto mode, `Engine.answerAlone` says yes for the person to the actions in `goesAlone` in `src/code/mode.ts`, one at a time. Whatever is not in that list waits for the person, also what is added later.
- A file that git ignores can be changed too. Changing one with the file tools can be undone, but not what a command does to it.
- The limits are those of the runtime, with values of our own. Steps are the times that the AI model is asked. The cost is an estimate, and a model without a known price is only held by the steps.
- `src/code/review.ts` works out what the steps of a chat changed together. Putting back is a step like all others, so `/undo` has it.
- The test set in C02 runs in this mode.
