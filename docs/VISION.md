# Vision

Netro Code is an assistant that works in your code with you. You say what you want, it finds its way around the project, makes the change, runs the tests, and shows you what it did.

It is one part of Netro. The [vision for all of Netro](https://github.com/ya-spark/netro-platform/blob/main/docs/VISION.md) is in `netro-platform`.

## Who it is for

Developers. The first version is a command line tool, so it is for people who already work in a terminal. The VS Code extension comes next, for everyone who codes in an editor.

## How it feels to use

You open a terminal in your repo and run `netro code`. The first time, it asks whether you trust this folder. The folder becomes a project, with its own rules, memory and chats.

You type "the date filter ignores the time zone, fix it". It searches the code, tells you what it found, and changes two files. You see each change as a diff and accept it, reject it or say what to do differently. It asks to run the tests, and you choose "always" for that command. They pass. It offers a commit on a new branch, and later a pull request.

If you do not like the result, one command puts the files back as they were.

You choose how freely it works:

| Mode     | What it does                                                             |
| -------- | ------------------------------------------------------------------------ |
| **Plan** | Reads and searches only, then gives you a plan to approve                |
| **Ask**  | Asks before each change and each command. This is the starting mode      |
| **Auto** | Works on its own inside the project, and shows you everything at the end |

## What we hold to

- **You decide.** Pushing, opening a pull request and anything outside the project need your yes, or a rule you set, in every mode.
- **Everything can be reviewed and undone.** Every changed file is shown, including those changed by a command.
- **Your choice of AI.** Claude, OpenAI, Gemini, or a model on your own computer. With a local model, your code never leaves the computer.
- **It works by itself, or from somewhere else.** Use it alone in the terminal, or let the VS Code extension or NetroBot call it. None of them needs the others.
- **Better together.** With the rest of Netro, it uses the same gateway, and Netro Assistant can pass it work.

## Where it is going

1. The command line tool.
2. The VS Code extension, and other editors through the same connection.
3. A Code section in the Netro app.

All three run the same Netro Code underneath, so a project behaves the same in each.
