# C08. Changes, review and undo

You see every change, keep what you want, and can go back.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C03 (R10), C05, C06

## What it does

- A change is shown as a diff before it is written. You accept or reject a whole file or one part, or say what to do differently.
- The assistant is told what was rejected, so that it does not carry on as if it was there.
- A change that does not fit the file as it is now is refused, and the assistant reads the file again.
- Before each step that changes something, a copy of the project's files is saved in Netro Code's own data, not in your git history.
- You can undo the last step, or go back to any earlier one. This also covers files changed by a command.
- If you edited a file yourself since then, undo shows this and asks first.
- It says what undo does not cover: files that git ignores, and anything outside the project.
- Old copies are deleted after a time, so they do not fill the disk.

## Done when

- [x] Accepting one part of a change and rejecting another leaves the file exactly as chosen.
- [x] After undo, every file git tracks and every new file is as it was before the step, including after a command changed them.
- [x] Undo never overwrites a user's own edit without asking.
- [x] `git log` and `git stash list` are the same before and after.
- [x] Line endings and file permissions are kept, also on Windows.

## How it is built

- `src/code/steps.ts` keeps each step that changed files. For a change to one file only that file is copied. For a command, all files are looked at before and after it.
- "The project's files" are those that git tracks and every new one, or without git all that no `.gitignore` leaves out. The copies are kept for 30 days.
- Taking one part of a change is done by the engine. Choosing it with the keyboard comes with the screen in C06.
- Going back to a step undoes all that came after it, also from other chats, because later steps build on earlier ones. Files that you edited since are left as they are, unless you say that they should go back too.
- What you change in an editor while a command runs counts as done by the command.
- Files over 50 MB are not copied. In a folder without git, neither are links.

## Not in this item

Reviewing in VS Code is C18.
