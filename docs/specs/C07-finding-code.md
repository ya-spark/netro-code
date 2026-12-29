# C07. Finding code

Netro Code finds the right part of a project by itself.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C05, C03 (R10) and R12

## What it does

- Searches text in files with ripgrep, and finds files by name.
- Leaves out what git ignores, and files that usually hold passwords, such as `.env`. If you ask about one of those by name, it asks you first.
- Long results are shortened, and say how much was left out.
- Code reaches the AI model word for word.

## Done when

- [ ] It answers "where is this handled?" correctly in the test set.
- [x] A password in `.env` never appears in what is sent to an AI model, unless the user said yes to that file.
- [x] A search in a project with 50,000 files takes less than two seconds on an ordinary laptop.
- [x] It works in a folder without git.

## How it is built

- The tools are `search_code` and `find_files`, next to those of the runtime for reading a file and listing a folder.
- A file that git ignores can be read when it is asked for by its path, such as the types of a library in `node_modules`. Only files that usually hold passwords ask first.
- A command that you allow, such as `cat .env`, can still show a password.

## Not in this item

The index of functions and classes is C14.
