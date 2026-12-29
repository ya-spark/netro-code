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
- [ ] A password in `.env` never appears in what is sent to an AI model, unless the user said yes to that file.
- [ ] A search in a project with 50,000 files takes less than two seconds on an ordinary laptop.
- [ ] It works in a folder without git.

## Not in this item

The index of functions and classes is C14.
