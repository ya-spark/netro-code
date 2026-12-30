import { short } from '../../../../src/code/words.js';
import {
  type Bar,
  bars,
  costText,
  type Filter,
  filtered,
  type Group,
  groups,
  lines,
  money,
  sum,
  times,
  top,
  type Usage,
  type UsageWish,
  whole,
} from '../usage.js';
import { make } from './make.js';

type Measure = 'cost' | 'tokens';
interface State {
  filter: Filter;
  group: Group;
  measure?: Measure | undefined;
}

declare function acquireVsCodeApi(): {
  postMessage(wish: UsageWish): void;
  getState(): State | undefined;
  setState(state: State): void;
};
const vscode = acquireVsCodeApi();

/** More lines than this say nothing, and make the window slow. */
const most = 500;

let usage: Usage | undefined;
// VS Code makes the page again when it moves to another window.
const state: State = vscode.getState() ?? {
  filter: { time: 'week', from: '', to: '', model: '', chat: '' },
  group: 'model',
};
const { filter } = state;

function change(does: () => void): void {
  does();
  vscode.setState(state);
  draw();
}

const labelled = (name: string, control: HTMLElement) => make('label', {}, name, control);
const option = (value: string, name: string) => make('option', { value, title: name }, name);

const time = make(
  'select',
  { onchange: () => change(() => (filter.time = time.value as Filter['time'])) },
  ...Object.entries(times).map(([value, name]) => option(value, name)),
);
const day = (end: 'from' | 'to') => {
  const input = make('input', { type: 'date', value: filter[end] });
  input.onchange = () => change(() => (filter[end] = input.value));
  return input;
};
const [from, to] = [day('from'), day('to')];
const own = make('span', { className: 'own' }, labelled('From', from), labelled('To', to));
const model = make('select', { onchange: () => change(() => (filter.model = model.value)) });
const chat = make('select', { onchange: () => change(() => (filter.chat = chat.value)) });
const clear = make(
  'button',
  {
    ...{ type: 'button', className: 'link' },
    onclick: () =>
      change(() =>
        Object.assign(filter, { time: 'all', from: '', to: '', model: '', chat: '' } as Filter),
      ),
  },
  'Show everything',
);

/** Buttons of which one is pressed. */
function switcher<T extends string>(about: string, names: [T, string][], choose: (one: T) => void) {
  const buttons = names.map(([value, name]) =>
    make('button', { type: 'button', onclick: () => change(() => choose(value)) }, name),
  );
  const element = make('div', { className: 'switch', role: 'group' }, ...buttons);
  element.setAttribute('aria-label', about);
  const press = (now: T) =>
    buttons.forEach((button, at) => (button.ariaPressed = String(names[at]![0] === now)));
  return { element, press };
}
const measures = switcher<Measure>(
  'What the chart shows',
  [
    ['cost', 'Cost'],
    ['tokens', 'Tokens'],
  ],
  (one) => (state.measure = one),
);
const grouping = switcher(
  'What each line of the table is',
  Object.entries(groups) as [Group, string][],
  (one) => (state.group = one),
);

const title = make('h1');
const tiles = make('div', { id: 'tiles' });
const about = make('h2');
const chart = make('div', { id: 'chart', tabIndex: 0, role: 'img' });
const tip = make('div', { id: 'tip', hidden: true, role: 'status' });
const table = make('table');
const more = make('p', { className: 'quiet' });
const problem = make('p', { id: 'problem', hidden: true, role: 'alert' });
const nothing = make('p', { id: 'nothing' });
const found = make(
  'div',
  {},
  tiles,
  make('section', {}, make('header', {}, about, measures.element), chart),
  make('section', {}, make('header', {}, make('h2', {}, 'By'), grouping.element), table, more),
);
const page = make(
  'main',
  { hidden: true },
  title,
  make(
    'div',
    { id: 'filters' },
    ...[labelled('Time', time), own, labelled('AI model', model), labelled('Chat', chat), clear],
  ),
  nothing,
  found,
  make(
    'p',
    { className: 'quiet' },
    'The cost is an estimate from the known prices. The bill of your AI provider is what counts.',
  ),
);
document.body.append(problem, page, tip);

function choices(select: HTMLSelectElement, all: string, now: string, names: [string, string][]) {
  select.replaceChildren(option('', all), ...names.map(([value, name]) => option(value, name)));
  select.value = now;
}

function drawFilters({ spent, now }: Usage): void {
  time.value = filter.time;
  own.hidden = filter.time !== 'own';
  [from.value, to.value] = [filter.from, filter.to];
  const models = [...new Set(spent.map((one) => one.model))].sort();
  if (!models.includes(filter.model)) filter.model = '';
  choices(
    model,
    'All models',
    filter.model,
    models.map((name) => [name, name]),
  );
  // The newest first.
  const chats = new Map(spent.toReversed().map((one) => [one.chatId, one.chat]));
  if (!chats.has(filter.chat)) filter.chat = '';
  const names = [...chats].map(([id, name]): [string, string] => [
    id,
    id === now ? `This chat: ${name}` : name,
  ]);
  names.sort(([a], [b]) => Number(b === now) - Number(a === now));
  choices(chat, 'All chats', filter.chat, names);
  clear.hidden = filter.time === 'all' && !filter.model && !filter.chat;
}

let shown: { bars: Bar[]; columns: HTMLElement[] } = { bars: [], columns: [] };
let marked = -1;

function mark(at: number): void {
  shown.columns[marked]?.classList.remove('marked');
  const [bar, column] = [shown.bars[at], shown.columns[at]];
  marked = bar ? at : -1;
  tip.hidden = !bar;
  if (!bar || !column) return;
  column.classList.add('marked');
  const { input, output, requests } = bar;
  tip.replaceChildren(
    make('strong', {}, costText(bar)),
    make('div', {}, `${whole(input)} tokens in`),
    make('div', {}, `${whole(output)} tokens out`),
    make('div', {}, requests === 1 ? '1 request' : `${whole(requests)} requests`),
    make('div', { className: 'quiet' }, bar.name),
  );
  const place = column.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = tip;
  const right = place.right + 8;
  const left = right + width < innerWidth ? right : place.left - width - 8;
  tip.style.left = `${Math.max(4, left) + scrollX}px`;
  tip.style.top = `${Math.max(4, place.top + place.height / 2 - height / 2) + scrollY}px`;
}

chart.onkeydown = (event) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (event.key === 'Escape') return mark(-1);
  if (!step) return;
  event.preventDefault();
  const last = shown.bars.length - 1;
  mark(marked < 0 ? (step > 0 ? 0 : last) : Math.min(last, Math.max(0, marked + step)));
};
chart.onblur = chart.onpointerleave = () => mark(-1);

function drawChart(found: Bar[], by: string, measure: Measure): void {
  const value = (bar: Bar) => (measure === 'cost' ? bar.cost : bar.input + bar.output);
  const text = measure === 'cost' ? money : short;
  const highest = top(Math.max(...found.map(value)));
  about.textContent = `${measure === 'cost' ? 'Cost' : 'Tokens'} by ${by}`;
  chart.ariaLabel = `${about.textContent}. Use the left and right arrow keys to read it. The table has the same numbers.`;
  const columns = found.map((bar, at) => {
    const fill = make('div', { className: 'fill' });
    const part = value(bar) / highest;
    fill.style.height = part > 0 ? `max(2px, ${part * 100}%)` : '0';
    const column = make('div', { className: 'column', onpointerenter: () => mark(at) }, fill);
    return column;
  });
  const scale = [1, 0.5, 0].map((part) => {
    const line = make('div', { className: 'line' }, make('span', {}, text(highest * part)));
    line.style.bottom = `${part * 100}%`;
    return line;
  });
  // As many names as there is room for.
  const every = Math.ceil(found.length / 8);
  const names = found.map((bar, at) => make('span', {}, at % every === 0 && bar.short));
  chart.replaceChildren(
    make('div', { className: 'plot' }, ...scale, make('div', { className: 'columns' }, ...columns)),
    make('div', { className: 'names' }, ...names),
  );
  shown = { bars: found, columns };
}

function drawTable(all: ReturnType<typeof lines>): void {
  const heads = [groups[state.group], 'Requests', 'Tokens in', 'Tokens out', 'Cost'];
  const isRequest = state.group === 'request';
  if (isRequest) heads[1] = 'AI model';
  table.className = isRequest ? 'requests' : '';
  table.replaceChildren(
    make('thead', {}, make('tr', {}, ...heads.map((name) => make('th', { scope: 'col' }, name)))),
    make(
      'tbody',
      {},
      ...all
        .slice(0, most)
        .map((line) =>
          make(
            'tr',
            {},
            make('td', { title: line.name }, line.name),
            make('td', {}, isRequest ? line.model : whole(line.requests)),
            make('td', {}, whole(line.input)),
            make('td', {}, whole(line.output)),
            make('td', {}, costText(line)),
          ),
        ),
    ),
  );
  more.textContent =
    all.length > most ? `These are the first ${most} of ${whole(all.length)}.` : '';
}

const tile = (name: string, value: string, note = '') =>
  make(
    'div',
    { className: 'tile' },
    make('div', { className: 'quiet' }, name),
    make('div', { className: 'value' }, value),
    note !== '' && make('div', { className: 'quiet' }, note),
  );

function draw(): void {
  if (!usage) return;
  mark(-1);
  const now = new Date();
  drawFilters(usage);
  title.textContent = `Tokens and cost in ${usage.project}`;
  const spent = filtered(usage.spent, filter, now);
  found.hidden = spent.length === 0;
  nothing.hidden = !found.hidden;
  nothing.textContent =
    usage.spent.length === 0
      ? 'Nothing is used in this project yet. It shows here after your first message.'
      : 'Nothing was used with these filters.';
  if (found.hidden) return;
  const all = sum(spent);
  const { unknown } = all;
  tiles.replaceChildren(
    tile(
      'Estimated cost',
      unknown === all.requests ? 'Not known' : money(all.cost),
      unknown > 0 ? `${whole(unknown)} of ${whole(all.requests)} requests have no known price` : '',
    ),
    tile('Tokens in', whole(all.input)),
    tile('Tokens out', whole(all.output)),
    tile('Requests', whole(all.requests)),
  );
  // A model on your own computer costs nothing, so its cost would be an empty chart.
  const measure = state.measure ?? (all.cost > 0 ? 'cost' : 'tokens');
  measures.press(measure);
  grouping.press(state.group);
  const { by, bars: parts } = bars(spent, filter, now);
  drawChart(parts, by, measure);
  drawTable(lines(spent, state.group));
}

window.addEventListener('message', ({ data }: MessageEvent<Usage>) => {
  problem.textContent = data.problem ?? '';
  problem.hidden = !data.problem;
  // What was there stays, as it is still true.
  if (data.problem) return;
  usage = data;
  page.hidden = false;
  draw();
});
vscode.postMessage({ type: 'ready' });
