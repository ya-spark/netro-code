import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { say, type Workshop, workshop } from '../testing/engine.js';
import { Conversation } from './conversation.js';
import { definitionsIn, named, outline } from './definitions.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());

const samples: Record<string, [text: string, expected: string[]]> = {
  'a.ts': [
    `// function comment() {}
export const LIMIT = 5;
export default class Store<T> extends Base {
  constructor(private a: string) {}
  static async get(id: number): Promise<T> {
    const inner = () => call();
    return inner();
  }
  handle = () => {};
}
export interface Shape { area(): number }
type Id = string;
enum Color { Red }
export const add = (a: number, b: number) => a + b;
declare function given(x: string): void;
namespace Deep { export function low() {} }
get();`,
    [
      '2-2 LIMIT',
      '3-10 Store',
      '4-4  constructor',
      '5-8  get',
      '6-6   inner hidden',
      '9-9  handle',
      '11-11 Shape',
      '12-12 Id',
      '13-13 Color',
      '14-14 add',
      '15-15 given',
      '16-16 Deep',
      '16-16  low',
    ],
  ],
  'a.jsx': [
    'export function App() {\n  return <A onClick={() => 1} />;\n}\nclass B { #x = () => 1; go() {} }\nfunction* walk() {}',
    ['1-3 App', '4-4 B', '4-4  #x', '4-4  go', '5-5 walk'],
  ],
  'a.py': [
    '@cached\ndef top(a):\n    def low(): pass\n    return low\n\nclass Dog(Animal):\n    async def bark(self):\n        pass\n',
    ['2-4 top', '3-3  low hidden', '6-8 Dog', '7-8  bark'],
  ],
  'a.go': [
    'package a\n\ntype Dog struct{}\n\nfunc (d *Dog) Bark() string {\n\treturn "x"\n}\n\nfunc New() Dog { return Dog{} }\n',
    ['3-3 Dog', '5-7 Bark', '9-9 New'],
  ],
  'A.java': [
    'class A {\n  A() {}\n  @Override\n  public String toString() {\n    return "";\n  }\n  enum E { X }\n  record P(int x) {}\n}\ninterface I { void go(); }\n',
    ['1-9 A', '2-2  A', '3-6  toString', '7-7  E', '8-8  P', '10-10 I', '10-10  go'],
  ],
  'a.cs': [
    'namespace N;\npublic class A {\n  public int Size { get; set; }\n  public A() {}\n  void Go() { }\n}\nstruct S {}\n',
    ['2-6 A', '3-3  Size', '4-4  A', '5-5  Go', '7-7 S'],
  ],
  'a.cpp': [
    'namespace n {\nclass Dog {\n public:\n  int bark() { return 1; }\n};\n}\nint* n::Dog::run(int a) const {\n  return 0;\n}\nstruct Dog *made;\nstatic int\nadd(int a) { return a; }\n',
    ['1-6 n', '2-5  Dog', '4-4   bark', '7-9 n::Dog::run', '11-12 add'],
  ],
  'a.c': [
    'typedef struct { int a; } point;\nstruct dog { int x; };\nint main(void) { return 0; }\n',
    ['1-1 point', '2-2 dog', '3-3 main'],
  ],
  'a.rs': [
    'pub struct Dog;\nimpl Dog {\n    pub fn bark(&self) -> u8 { 1 }\n}\ntrait Pet { fn name(&self); }\nmacro_rules! m { () => {} }\n',
    ['1-1 Dog', '2-4 Dog', '3-3  bark', '5-5 Pet', '5-5  name', '6-6 m'],
  ],
  'a.rb': [
    'module M\n  class Dog\n    def bark; end\n    def self.make\n    end\n  end\nend\n',
    ['1-7 M', '2-6  Dog', '3-3   bark', '4-5   make'],
  ],
  'a.php': [
    '<?php\nfunction go() {}\nclass Dog {\n  public function bark() {}\n}\ninterface Pet {}\n',
    ['2-2 go', '3-5 Dog', '4-4  bark', '6-6 Pet'],
  ],
};

test.each(Object.entries(samples))(
  'knows what is defined in %s',
  async (path, [text, expected]) => {
    const found = await definitionsIn(path, text);
    expect(
      found!.map(
        ({ from, to, depth, name, hidden }) =>
          `${from}-${to} ${' '.repeat(depth)}${name}${hidden ? ' hidden' : ''}`,
      ),
    ).toEqual(expected);
  },
);

test('a file with a mistake gives what can be read, and others give nothing', async () => {
  const found = await definitionsIn('a.ts', 'function a() {}\nconst = = ;\nfunction b() {}\n');
  expect(found!.map(({ name }) => name)).toEqual(['a', 'b']);
  expect(await definitionsIn('a.md', '# A')).toBeUndefined();
});

test('finds by name, as the files are now, and never in what is left out', async () => {
  const project = await shop.project('app', {
    '.gitignore': 'out/\n',
    'src/a.ts': 'class Store {\n  get() {}\n}\nclass Other {\n  get() {}\n}\n',
    'src/b.ts': '// get\nget();\nexport function getAll() {}\n',
    'out/a.ts': 'function get() {}\n',
  });
  expect(await named(project, { name: 'get' })).toEqual({
    found: { 'src/a.ts': '2-2: get() {}\n5-5: get() {}' },
  });
  expect(await named(project, { name: 'Store.get' })).toEqual({
    found: { 'src/a.ts': '2-2: get() {}' },
  });
  expect(await named(project, { name: 'ETA' })).toMatchObject({
    found: { 'src/b.ts': '3-3: export function getAll() {}' },
  });
  expect(await named(project, { name: 'nothing' })).toMatchObject({ found: {} });
  await writeFile(join(project.root, 'src/a.ts'), '\n\nclass Store {}\n');
  expect(await named(project, { name: 'Store' })).toEqual({
    found: { 'src/a.ts': '3-3: class Store {}' },
  });
  expect(await outline(project, { path: 'src' })).toEqual({
    found: { 'src/a.ts': '3-3: class Store {}', 'src/b.ts': '3-3: export function getAll() {}' },
  });
});

test('the assistant can use it', async () => {
  const project = await shop.project('app', { 'a.ts': 'class Store {\n  get() {}\n}\n' });
  const engine = await shop.start(project);
  shop.does(['find_definitions', { path: 'a.ts' }], ['find_definitions', { name: 'get' }]);
  await say(engine, 'Go');
  const results = shop.ai.requests.at(-1)!.messages.filter(({ role }) => role === 'tool');
  expect(results.map(({ content }) => (JSON.parse(content) as { found: unknown }).found)).toEqual([
    { 'a.ts': '1-3: class Store\n  2-2: get() {}' },
    { 'a.ts': '2-2: get() {}' },
  ]);
});

test('the assistant hears of a change that breaks the code, but not of an older mistake', async () => {
  const project = await shop.project('app', {
    'a.js': 'const a = 1;\nconst b = 2;\n',
    'old.js': 'const = ;\nconst b = 2;\n',
    'b.md': 'x\n',
  });
  const engine = await shop.start(project);
  await engine.setMode('auto');
  const change = async (path: string, text: string) => {
    shop.does(['folder_read', { path }], ['folder_write', { path, text }]);
    const chat = new Conversation(engine, () => {});
    await chat.send('Go');
    await chat.settled();
    return shop.ai.requests.at(-1)!.messages.at(-1)!.content;
  };
  expect(await change('a.js', 'const a = 1;\\nconst b = 2;\n')).toContain('near line 1: const a');
  expect(await change('a.js', 'const a = 3;\n')).not.toContain('near line');
  expect(await change('old.js', 'const = ;\n')).not.toContain('near line');
  expect(await change('b.md', 'const = ;\n')).not.toContain('near line');
});
