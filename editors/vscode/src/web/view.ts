import MarkdownIt from 'markdown-it';
import type { Item, Shown } from '../chat.js';
import type { Wish } from '../talk.js';

declare function acquireVsCodeApi(): {
  postMessage(wish: Wish): void;
  getState(): { draft: string } | undefined;
  setState(state: { draft: string }): void;
};

const vscode = acquireVsCodeApi();
// An answer cannot bring its own HTML or pictures.
const markdown = new MarkdownIt({ html: false, linkify: false }).disable('image');

type Part = Node | string | false | undefined;

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  about: Partial<HTMLElementTagNameMap[K]> = {},
  ...parts: Part[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), about);
  element.append(...parts.filter((part) => part !== undefined && part !== false));
  return element;
}

const list = make('div', { id: 'items', role: 'log' });
const about = make('div', { id: 'about' });
const box = make('textarea', { id: 'box', rows: 3, placeholder: 'What should be done?' });
box.setAttribute('aria-label', 'Message');
const go = make('button', { id: 'go', type: 'submit' }, 'Send');
const choices = make('div', { id: 'choices' });
const used = make('div', {
  id: 'used',
  title: 'What this chat has used. The cost is an estimate. Write /usage for more.',
});
const names = make('ul', { id: 'commands', hidden: true });
const form = make(
  'form',
  { id: 'form' },
  names,
  about,
  box,
  make('div', { id: 'bar' }, choices, go),
  used,
);
document.body.append(list, form);

let shown: Shown | undefined;
/** What each item looked like, so that only what is new is made again. */
let made: string[] = [];

box.value = vscode.getState()?.draft ?? '';
const keep = () => vscode.setState({ draft: box.value });

const links = (at: number, count: number, name: string) =>
  Array.from({ length: count }, (_, change) =>
    make(
      'button',
      {
        ...{ type: 'button', className: 'link' },
        onclick: () => vscode.postMessage({ type: 'open', at, change }),
      },
      count === 1 ? name : `${name} ${change + 1}`,
    ),
  );

const signs = { waiting: '○', doing: '●', done: '✓', failed: '✗' } as const;
const said = { waiting: 'Waiting', doing: 'Working', done: 'Done', failed: 'Failed' } as const;

function draw(item: Item, at: number): HTMLElement {
  if (item.type === 'answer') {
    const element = make('div', { className: 'answer' });
    element.innerHTML = markdown.render(item.text);
    return element;
  }
  if (item.type === 'step') {
    const sign = make('span', { className: 'sign', role: 'img' }, signs[item.state]);
    sign.setAttribute('aria-label', said[item.state]);
    return make(
      'div',
      { className: `step ${item.state}` },
      make('div', {}, sign, ' ', item.title, ' ', ...links(at, item.changes, 'Show change')),
      item.text !== '' && make('pre', {}, item.text),
    );
  }
  if (item.type === 'question') {
    const { question, options, answer } = item;
    return make(
      'div',
      { className: `question${answer === undefined ? ' open' : ''}` },
      make('strong', {}, item.title),
      item.text !== '' && make('pre', {}, item.text),
      // Afterwards, the step has it.
      ...(answer === undefined ? links(at, item.changes, 'Show change') : []),
      answer === undefined
        ? make(
            'div',
            { className: 'options' },
            ...options.map(({ id, name }, place) =>
              make(
                'button',
                {
                  ...{ type: 'button', className: place === 0 ? '' : 'other' },
                  onclick: () => vscode.postMessage({ type: 'answer', question, id }),
                },
                name,
              ),
            ),
          )
        : make('div', { className: 'answered' }, answer),
    );
  }
  return make('div', { className: item.type }, item.text);
}

function drawItems({ items }: Shown): void {
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 30;
  const now = items.map((item) => JSON.stringify(item));
  while (list.children.length > items.length) list.lastElementChild!.remove();
  items.forEach((item, at) => {
    const before = list.children[at];
    if (before && made[at] === now[at]) return;
    const element = draw(item, at);
    if (before) before.replaceWith(element);
    else list.append(element);
  });
  made = now;
  if (atEnd) list.scrollTop = list.scrollHeight;
}

function drawAbout({ needsSetup, attached, unsaved }: Shown): void {
  about.replaceChildren(
    ...(needsSetup
      ? [
          make(
            'p',
            {},
            'Netro Code needs an AI model. ',
            make(
              'button',
              { type: 'button', onclick: () => vscode.postMessage({ type: 'setup' }) },
              'Choose one',
            ),
          ),
        ]
      : []),
    ...attached.map((name, at) => {
      const remove = make(
        'button',
        {
          ...{ type: 'button', className: 'link', title: 'Remove' },
          onclick: () => vscode.postMessage({ type: 'detach', at }),
        },
        '×',
      );
      remove.setAttribute('aria-label', `Remove ${name}`);
      return make('span', { className: 'attached' }, name, ' ', remove);
    }),
    ...(unsaved > 0
      ? [
          make(
            'p',
            { className: 'note' },
            unsaved === 1
              ? 'A file is not saved. Netro Code does not see what you changed in it.'
              : `${unsaved} files are not saved. Netro Code does not see what you changed in them.`,
          ),
        ]
      : []),
  );
}

let choicesMade = '';
function drawChoices(all: Shown['choices']): void {
  // A list that is open must not be made again.
  const now = JSON.stringify(all);
  if (now === choicesMade) return;
  choicesMade = now;
  choices.replaceChildren(
    ...all.map(({ id, name, now, options }) => {
      const select = make(
        'select',
        {
          title: options.find(({ value }) => value === now)?.about ?? name,
          onchange: () => {
            // It shows what counts, which is known when the answer comes.
            choicesMade = '';
            vscode.postMessage({ type: 'choose', id, value: select.value });
          },
        },
        ...options.map((one) =>
          make('option', { value: one.value, title: one.about ?? '' }, one.name),
        ),
      );
      select.setAttribute('aria-label', name);
      select.value = now;
      return select;
    }),
  );
}

function drawCommands(): void {
  const typed = /^\/(\S*)$/.exec(box.value)?.[1];
  const found =
    typed === undefined ? [] : (shown?.commands ?? []).filter(({ name }) => name.startsWith(typed));
  names.hidden = found.length === 0;
  names.replaceChildren(
    ...found.map(({ name, about }) =>
      make(
        'li',
        {},
        make(
          'button',
          {
            ...{ type: 'button', className: 'link' },
            onclick: () => {
              box.value = `/${name} `;
              keep();
              drawCommands();
              box.focus();
            },
          },
          `/${name}`,
        ),
        ` ${about}`,
      ),
    ),
  );
}

function drawGo(): void {
  const busy = shown?.busy ?? false;
  go.textContent = busy ? 'Stop' : 'Send';
  go.disabled = !busy && (shown === undefined || shown.needsSetup || box.value.trim() === '');
}

window.addEventListener('message', ({ data }: MessageEvent<Shown>) => {
  shown = data;
  drawItems(shown);
  drawAbout(shown);
  drawChoices(shown.choices);
  used.textContent = shown.used && `This chat: ${shown.used}`;
  drawCommands();
  drawGo();
});

box.addEventListener('input', () => {
  keep();
  drawCommands();
  drawGo();
});
box.addEventListener('keydown', (event) => {
  // Enter also ends a word in some languages.
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!shown?.busy) form.requestSubmit();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (shown?.busy) return vscode.postMessage({ type: 'stop' });
  const text = box.value.trim();
  if (text === '' || go.disabled) return;
  vscode.postMessage({ type: 'send', text });
  box.value = '';
  keep();
  drawCommands();
  drawGo();
  list.scrollTop = list.scrollHeight;
});

if (!shown) drawGo();
vscode.postMessage({ type: 'ready' });
