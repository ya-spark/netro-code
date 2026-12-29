import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '@netro-runtime/contracts';
import { isSecret } from '@netro-runtime/core';
import { Language, Parser, Query } from 'web-tree-sitter';
import { textOf } from './diff.js';
import type { Project } from './project.js';
import { ripgrep, shown } from './search.js';

/** Something that has a name in the code, such as a function. */
export interface Definition {
  name: string;
  /** Counted from 1. */
  from: number;
  to: number;
  /** The line it begins with, such as "export function add(a: number, b: number)". */
  line: string;
  /** How many of the others it is in. */
  depth: number;
  /** In a function, so it is not to be used from somewhere else. */
  hidden: boolean;
}

interface Kind {
  grammar: string;
  /** What is a definition. "@run" is one with steps in it, and "@name" is what it is called. */
  query: string;
}

const script = `
  (function_declaration name: (_) @name) @run
  (generator_function_declaration name: (_) @name) @run
  (method_definition name: (_) @name) @run
  (class_declaration name: (_) @name) @def
  (variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @run
  (program (lexical_declaration (variable_declarator name: (identifier) @name) @def))
  (program (export_statement (lexical_declaration (variable_declarator name: (identifier) @name) @def)))
`;
const typed = `${script}
  (abstract_class_declaration name: (_) @name) @def
  (interface_declaration name: (_) @name) @def
  (type_alias_declaration name: (_) @name) @def
  (enum_declaration name: (_) @name) @def
  (function_signature name: (_) @name) @def
  (abstract_method_signature name: (_) @name) @def
  (internal_module name: (_) @name) @def
  (public_field_definition name: (_) @name value: (arrow_function)) @run
`;

const kinds: Record<string, Kind> = {
  typescript: { grammar: 'typescript', query: typed },
  tsx: { grammar: 'tsx', query: typed },
  javascript: {
    grammar: 'javascript',
    query: `${script}\n(field_definition property: (_) @name value: (arrow_function)) @run`,
  },
  python: {
    grammar: 'python',
    query: `
      (function_definition name: (_) @name) @run
      (class_definition name: (_) @name) @def`,
  },
  go: {
    grammar: 'go',
    query: `
      (function_declaration name: (_) @name) @run
      (method_declaration name: (_) @name) @run
      (type_spec name: (_) @name) @def
      (type_alias name: (_) @name) @def`,
  },
  java: {
    grammar: 'java',
    query: `
      (class_declaration name: (_) @name) @def
      (interface_declaration name: (_) @name) @def
      (enum_declaration name: (_) @name) @def
      (record_declaration name: (_) @name) @def
      (annotation_type_declaration name: (_) @name) @def
      (method_declaration name: (_) @name) @run
      (constructor_declaration name: (_) @name) @run`,
  },
  csharp: {
    grammar: 'c-sharp',
    query: `
      (class_declaration name: (_) @name) @def
      (interface_declaration name: (_) @name) @def
      (struct_declaration name: (_) @name) @def
      (enum_declaration name: (_) @name) @def
      (record_declaration name: (_) @name) @def
      (delegate_declaration name: (_) @name) @def
      (property_declaration name: (_) @name) @def
      (method_declaration name: (_) @name) @run
      (constructor_declaration name: (_) @name) @run
      (local_function_statement name: (_) @name) @run`,
  },
  cpp: {
    grammar: 'cpp',
    query: `
      (function_definition declarator: (_) @name) @run
      (class_specifier name: (_) @name body: (_)) @def
      (struct_specifier name: (_) @name body: (_)) @def
      (union_specifier name: (_) @name body: (_)) @def
      (enum_specifier name: (_) @name body: (_)) @def
      (namespace_definition name: (_) @name) @def
      (alias_declaration name: (_) @name) @def
      (type_definition declarator: (type_identifier) @name) @def
      (preproc_function_def name: (_) @name) @def`,
  },
  rust: {
    grammar: 'rust',
    query: `
      (function_item name: (_) @name) @run
      (function_signature_item name: (_) @name) @def
      (struct_item name: (_) @name) @def
      (enum_item name: (_) @name) @def
      (union_item name: (_) @name) @def
      (trait_item name: (_) @name) @def
      (type_item name: (_) @name) @def
      (mod_item name: (_) @name body: (_)) @def
      (macro_definition name: (_) @name) @def
      (impl_item type: (_) @name) @def`,
  },
  ruby: {
    grammar: 'ruby',
    query: `
      (method name: (_) @name) @run
      (singleton_method name: (_) @name) @run
      (class name: (_) @name) @def
      (module name: (_) @name) @def`,
  },
  php: {
    grammar: 'php',
    query: `
      (function_definition name: (_) @name) @run
      (class_declaration name: (_) @name) @def
      (interface_declaration name: (_) @name) @def
      (trait_declaration name: (_) @name) @def
      (enum_declaration name: (_) @name) @def
      (method_declaration name: (_) @name) @run`,
  },
};

const endings: Record<string, string> = {
  ...{ '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'tsx' },
  ...{ '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript' },
  ...{ '.py': 'python', '.pyi': 'python', '.go': 'go', '.java': 'java', '.cs': 'csharp' },
  ...{ '.c': 'cpp', '.h': 'cpp', '.cc': 'cpp', '.cpp': 'cpp', '.cxx': 'cpp' },
  ...{ '.hh': 'cpp', '.hpp': 'cpp', '.hxx': 'cpp', '.rs': 'rust', '.rb': 'ruby', '.php': 'php' },
};
const kindOf = (path: string) => endings[extname(path).toLowerCase()];

/** A larger one was made by a program. */
const largest = 1_000_000;
const longestLine = 160;

const { resolve } = createRequire(import.meta.url);
/** What the packed program needs, by the name it has there. */
export const grammars = () =>
  [
    'web-tree-sitter',
    ...new Set(Object.values(kinds).map((one) => `tree-sitter-${one.grammar}`)),
  ].map((name) => ({ name, file: fileOf(name) }));
const fileOf = (name: string) =>
  name === 'web-tree-sitter'
    ? resolve('web-tree-sitter/web-tree-sitter.wasm')
    : resolve(`@vscode/tree-sitter-wasm/wasm/${name}.wasm`);

/** In the packed program all of them are beside it. */
async function grammar(name: string): Promise<Uint8Array> {
  const packed = fileURLToPath(new URL(`../../grammars/${name}.wasm`, import.meta.url));
  return readFile(packed).catch(() => readFile(fileOf(name)));
}

let begun: Promise<void> | undefined;
const loaded = new Map<string, Promise<{ parser: Parser; query: Query }>>();

function reader(kind: string) {
  let found = loaded.get(kind);
  if (!found) {
    found = (async () => {
      begun ??= grammar('web-tree-sitter').then((wasmBinary) => Parser.init({ wasmBinary }));
      await begun;
      const { grammar: name, query } = kinds[kind]!;
      const language = await Language.load(await grammar(`tree-sitter-${name}`));
      const parser = new Parser();
      parser.setLanguage(language);
      return { parser, query: new Query(language, query) };
    })();
    loaded.set(kind, found);
  }
  return found;
}

/** What is defined in a text, from the top. Nothing for a language that is not known. */
export async function definitionsIn(path: string, text: string): Promise<Definition[] | undefined> {
  const kind = kindOf(path);
  if (kind === undefined) return undefined;
  const { parser, query } = await reader(kind);
  const tree = parser.parse(text);
  if (!tree) return [];
  try {
    const lines = text.split('\n');
    const found = new Map<number, Definition & { start: number; end: number; runs: boolean }>();
    for (const { captures } of query.matches(tree.rootNode)) {
      const name = captures.find((one) => one.name === 'name')?.node;
      const whole = captures.find((one) => one.name !== 'name');
      if (!name || !whole) continue;
      const { node } = whole;
      const runs = whole.name === 'run';
      // Two patterns can be about the same one.
      if (found.has(node.id) && !runs) continue;
      const from = node.startPosition.row;
      // What is above it, such as "@Override", says less.
      const line = lines[name.startPosition.row]!.trim().replace(/\s*[{:]?$/, '');
      found.set(node.id, {
        name: nameOf(name.text),
        from: from + 1,
        to: node.endPosition.row + 1,
        line: line.length > longestLine ? `${line.slice(0, longestLine)}...` : line,
        depth: 0,
        hidden: false,
        start: node.startIndex,
        end: node.endIndex,
        runs,
      });
    }
    const all = [...found.values()].sort((a, b) => a.start - b.start || b.end - a.end);
    const around: typeof all = [];
    return all.map(({ start, end, runs, ...own }) => {
      while (around.length > 0 && around.at(-1)!.end <= start) around.pop();
      const definition = {
        ...own,
        depth: around.length,
        hidden: around.some((one) => one.runs),
      };
      around.push({ ...own, start, end, runs });
      return definition;
    });
  } finally {
    tree.delete();
  }
}

/** The first place that cannot be read as code, or nothing if all of it can. */
export async function mistakeIn(path: string, text: string): Promise<number | undefined> {
  const kind = kindOf(path);
  // Macros in C and C++ make good code look wrong.
  if (kind === undefined || kind === 'cpp' || text.length > largest) return undefined;
  const tree = (await reader(kind)).parser.parse(text);
  if (!tree) return undefined;
  try {
    let node = tree.rootNode;
    while (node.hasError && !node.isError && !node.isMissing) {
      const next = node.children.find((one) => one && (one.hasError || one.isMissing));
      if (!next) break;
      node = next;
    }
    return tree.rootNode.hasError ? node.startPosition.row + 1 : undefined;
  } finally {
    tree.delete();
  }
}

/** In C and C++ the name is in the middle, such as in "*Store::get(int id) const". */
function nameOf(text: string): string {
  const name = text.replace(/\([^]*$/, '').replace(/^[\s*&]+/, '');
  return name.replace(/<[^]*$/, '').trim();
}

/** What is known of a file, for as long as the file is the same. */
const known = new Map<string, { stamp: string; found: Definition[] | undefined }>();

async function definitionsOf(full: string): Promise<Definition[] | undefined> {
  const now = await stat(full, { bigint: true }).catch(() => undefined);
  if (!now?.isFile() || now.size > largest) return undefined;
  const stamp = `${now.size} ${now.mtimeNs} ${now.ctimeNs} ${now.ino}`;
  const before = known.get(full);
  if (before?.stamp === stamp) return before.found;
  const text = textOf(await readFile(full));
  const found = text === undefined ? undefined : await definitionsIn(full, text);
  // One written just now could change again without looking different.
  if (Date.now() - Number(now.mtimeMs) > 2000) known.set(full, { stamp, found });
  return found;
}

const mostFound = 60;
const mostLines = 250;
const patience = 4000;
const beforeNames =
  'function|class|interface|type|enum|const|let|def|func|fn|struct|trait|union|mod|module|namespace|record|void|async|static|public|private|protected';
const types = Object.keys(endings).flatMap((ending) => ['--type-add', `code:*${ending}`]);
const code = [...types, '--type', 'code', '--max-filesize', '1M'];

const lineOf = ({ from, to, line }: Definition) => `${from}-${to}: ${line}`;

/** Where something with this name, or with it in its name, is defined. */
export async function named(
  { root }: Pick<Project, 'root'>,
  { name, path = '.' }: { name: string; path?: string },
): Promise<Json> {
  // The last part of "Store.get" is what the definition has in it.
  const parts = name.split(/::|[.#]/).filter(Boolean);
  const own = parts.at(-1) ?? name;
  const inside = parts.at(-2);
  const begin = Date.now();
  const time = { over: false };

  const look = async (whole: boolean) => {
    const filesWith = async (words: string[]) => {
      const files: string[] = [];
      const all = ['--files-with-matches', '--sort', 'path', ...code, ...words, '--', path];
      const slow = await ripgrep(root, all, (line) => {
        const file = shown(line.replace(/\r$/, ''));
        if (!isSecret(file)) files.push(file);
      });
      time.over ||= slow;
      return files;
    };
    let files = await filesWith([
      '--fixed-strings',
      whole ? '--word-regexp' : '--ignore-case',
      `--regexp=${own}`,
    ]);
    if (files.length > 200) {
      // Such as "get". Those that seem to define it are read first, in case there is no time for all.
      const part = whole ? '' : '\\w*';
      const word = own.replace(/[^\p{L}\p{N}_]/gu, '\\$&');
      const first = await filesWith([
        '--ignore-case',
        `--regexp=\\b(${beforeNames})\\s+(\\([^)]*\\)\\s*)?${part}${word}\\b`,
      ]);
      files = [...new Set([...first, ...files])];
    }
    const found: { file: string; one: Definition }[] = [];
    for (const file of files) {
      // With one found among the likely files, the others are only looked at for a moment.
      if (Date.now() > begin + (found.length > 0 ? patience / 4 : patience)) {
        time.over = true;
        break;
      }
      const all = (await definitionsOf(join(root, file))) ?? [];
      const around: Definition[] = [];
      for (const one of all) {
        around.length = one.depth;
        around[one.depth] = one;
        const fits = whole
          ? one.name === own || one.name.endsWith(`::${own}`)
          : one.name.toLowerCase().includes(own.toLowerCase());
        const near = around.at(-2)?.name;
        if (fits && (inside === undefined || near === undefined || near === inside))
          found.push({ file, one });
      }
    }
    return found;
  };
  const exact = await look(true);
  const found = exact.length > 0;
  const all = found ? exact : await look(false);
  const byFile: Record<string, string> = {};
  for (const { file, one } of all.slice(0, mostFound))
    byFile[file] = [byFile[file], lineOf(one)].filter(Boolean).join('\n');
  return {
    found: byFile,
    ...(all.length === 0 && {
      note: 'Nothing with that name is defined here. It may come from a library, or be in a kind of file that this does not know. Try search_code.',
    }),
    ...(all.length > 0 &&
      !found && { note: 'Nothing has exactly that name. These have it in their name.' }),
    ...(all.length > mostFound && { leftOut: `${all.length - mostFound} more.` }),
    ...(time.over && { late: 'This took too long, so there may be more. Look in one folder.' }),
  };
}

/** What is defined in a file, or in all files of a folder. */
export async function outline(
  { root }: Pick<Project, 'root'>,
  { path = '.' }: { path?: string },
): Promise<Json> {
  const end = Date.now() + patience;
  const files: string[] = [];
  await ripgrep(root, ['--files', '--sort', 'path', ...code, '--', path], (line) => {
    const file = shown(line.replace(/\r$/, ''));
    if (!isSecret(file)) files.push(file);
  });
  const found: Record<string, string> = {};
  let count = 0;
  let read = 0;
  for (const file of files) {
    if (count >= mostLines || Date.now() > end) break;
    read++;
    const all = ((await definitionsOf(join(root, file))) ?? []).filter(({ hidden }) => !hidden);
    // In a folder, what is in a class would be too much.
    const some = files.length > 1 ? all.filter(({ depth }) => depth === 0) : all;
    if (some.length === 0) continue;
    const lines = some.map((one) => `${'  '.repeat(one.depth)}${lineOf(one)}`);
    const room = mostLines - count;
    found[file] = [
      ...lines.slice(0, room),
      ...(lines.length > room ? [`[${lines.length - room} more]`] : []),
    ].join('\n');
    count += lines.length;
  }
  const left = files.length - read;
  return {
    found,
    ...(count === 0 && {
      note: 'Nothing is defined here that this knows of. Read the file, or try search_code.',
    }),
    ...(left > 0 && { leftOut: `${left} more files. Look in one folder or file.` }),
  };
}
