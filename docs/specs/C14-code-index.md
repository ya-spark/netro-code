# C14. Code index

Netro Code knows the functions and classes of a project and where they are, so it needs fewer steps to find its way.

- **Step:** 2. Everyday use
- **Repo:** `netro-code`
- **Needs:** C02, C07

## What it does

- The assistant can ask where a function, class, method or type is defined, by all or a part of its name.
- It can ask for the outline of a file or folder: what is defined there, with the lines, without reading it all.
- It knows TypeScript, JavaScript, Python, Go, Java, C#, C, C++, Rust, Ruby and PHP. In other files, it searches for text as before.
- It leaves out the same files as the text search: what git ignores, and files that usually hold passwords.
- What it says is always as the files are now, also right after a change.

## Done when

- [x] For each of these languages it finds a function, a class and a method, with the right lines.
- [x] A name in a comment or a call is not taken for a definition.
- [x] Right after a change, it gives the new lines.
- [x] Finding a name in a project with 50,000 files takes less than two seconds on an ordinary laptop.
- [x] A file with a mistake in it still gives what can be read.

## How it is built

- One tool, `find_definitions`, in `src/code/definitions.ts`. With a name it finds where that is defined, and with only a path it gives the outline.
- There is no index on the disk that could be old. ripgrep finds the files that have the name in them, and [Tree-sitter](https://tree-sitter.github.io) reads only those. What was read is kept while the program runs and the file stays the same.
- For a common name such as `get` in a very large project, the files that look like they define it are read first, and it says that there may be more.
- The grammars come from `@vscode/tree-sitter-wasm`, which VS Code uses too. They add 2 MB to the install file.
- Whether it saves steps will show in the test set in C02, once there are results from before and after with the same model.

- The same reader checks each change. If a file could be read as code before and cannot any more, the assistant hears it at once, with the line. Not in C and C++, where macros make good code look wrong.

## Not in this item

Where something is used is still found with the text search. Search by meaning is under "Later" in the queue.
