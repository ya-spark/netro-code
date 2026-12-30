import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Change } from './chat.js';
import { Talk, type Wish } from './talk.js';
import type { Usage } from './usage.js';

const scheme = 'netro-change';

/** Shows both sides of a change, from what the program sent. Nothing is written to disk. */
class Changes implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private count = 0;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? '';
  }

  async show({ path, before, after }: Change, title: string): Promise<void> {
    const at = String(++this.count);
    // The name of the file tells VS Code which language it is.
    const [left, right] = [
      ['before', before ?? ''],
      ['after', after],
    ].map(([side, text]) => {
      const uri = vscode.Uri.file(path).with({ scheme, query: `${side}-${at}` });
      this.texts.set(uri.toString(), text!);
      return uri;
    });
    await vscode.commands.executeCommand(
      'vscode.diff',
      ...[left, right, `${basename(path)} (${title})`, { preview: true, preserveFocus: true }],
    );
  }

  forget(document: vscode.TextDocument): void {
    this.texts.delete(document.uri.toString());
  }

  /** Closes what was shown for a question that has its answer. */
  async close(title: string): Promise<void> {
    const tabs = vscode.window.tabGroups.all
      .flatMap(({ tabs }) => tabs)
      .filter(
        ({ input, label }) =>
          input instanceof vscode.TabInputTextDiff &&
          input.modified.scheme === scheme &&
          label.endsWith(`(${title})`),
      );
    if (tabs.length > 0) await vscode.window.tabGroups.close(tabs, true);
  }
}

const proposed = 'proposed change';

/** Puts one of our pages into its place in VS Code. */
function fill(webview: vscode.Webview, extension: vscode.Uri, page: string, title: string): void {
  const media = vscode.Uri.joinPath(extension, 'out');
  webview.options = { enableScripts: true, localResourceRoots: [media] };
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
  const nonce = randomBytes(16).toString('hex');
  // No pictures and no connections, so that an answer cannot send anything anywhere.
  const allowed = `default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'`;
  webview.html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${allowed}" />
    <link rel="stylesheet" href="${file(`${page}.css`)}" />
    <title>${title}</title>
  </head>
  <body>
    <script nonce="${nonce}" src="${file(`${page}.js`)}"></script>
  </body>
</html>`;
}

class ChatView implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | undefined;
  private talk: Talk | undefined;
  private folder: vscode.WorkspaceFolder | undefined;
  private timer: NodeJS.Timeout | undefined;
  /** The window for tokens and cost, and what it was last made from. */
  private usage: vscode.WebviewPanel | undefined;
  private used = '';

  constructor(
    private readonly extension: vscode.Uri,
    private readonly changes: Changes,
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    fill(view.webview, this.extension, 'view', 'Netro Code');
    view.webview.onDidReceiveMessage((wish: Wish) => void this.wish(wish));
    view.onDidDispose(() => (this.view = undefined));
  }

  private show(): void {
    // An answer comes in many small parts.
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      if (!this.talk) return;
      const { shown } = this.talk;
      void this.view?.webview.postMessage(shown);
      if (this.usage && shown.used !== this.used) void this.showUsage();
    }, 40);
  }

  private async wish(wish: Wish): Promise<void> {
    if (wish.type === 'setup') return this.setup();
    if (wish.type === 'ready') {
      if (!this.talk) await this.begin();
      return this.show();
    }
    if (wish.type === 'new') return this.newChat();
    if (wish.type === 'usage') return this.openUsage();
    const { talk } = this;
    if (!talk) return;
    if (wish.type === 'send') await talk.send(wish.text);
    else if (wish.type === 'stop') await talk.stop();
    else if (wish.type === 'answer') talk.answer(wish.question, wish.id);
    else if (wish.type === 'choose') await talk.choose(wish.id, wish.value);
    else if (wish.type === 'detach') talk.detach(wish.at);
    else if (wish.type === 'open') {
      const change = talk.changesOf(wish.at)[wish.change];
      const isQuestion = talk.shown.items[wish.at]?.type === 'question';
      if (change) await this.changes.show(change, isQuestion ? proposed : 'change');
    }
  }

  /** The program of the folder, which runs from now on. */
  private async begin(): Promise<Talk | undefined> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    this.folder ??=
      folders.length > 1
        ? await vscode.window.showWorkspaceFolderPick({
            placeHolder: 'Which folder is Netro Code for?',
          })
        : folders[0];
    if (!this.folder) return undefined;
    // Asked twice while the person was choosing.
    if (this.talk) return this.talk;
    this.talk = new Talk({
      command: vscode.workspace.getConfiguration('netro').get<string>('command') || 'netro',
      folder: this.folder.uri.fsPath,
      onShown: () => this.show(),
      onQuestion: (changes) => {
        void this.view?.show(true);
        const [first] = changes;
        if (first) void this.changes.show(first, proposed);
      },
      onAnswered: () => void this.changes.close(proposed),
    });
    this.countUnsaved();
    await this.talk.newChat();
    return this.talk;
  }

  countUnsaved(): void {
    const { folder } = this;
    if (!folder) return;
    const unsaved = vscode.workspace.textDocuments.filter(
      ({ isDirty, uri }) => isDirty && vscode.workspace.getWorkspaceFolder(uri) === folder,
    );
    this.talk?.unsaved(unsaved.length);
  }

  async newChat(): Promise<void> {
    await vscode.commands.executeCommand('netro.chat.focus');
    if (this.talk) await this.talk.newChat();
    else await this.begin();
  }

  async openChat(): Promise<void> {
    await vscode.commands.executeCommand('netro.chat.focus');
    const talk = this.talk ?? (await this.begin());
    if (!talk) return;
    try {
      const chats = await talk.earlier();
      const chosen = await vscode.window.showQuickPick(
        chats.map(({ title, updatedAt, sessionId }) => ({
          label: title ?? 'Chat',
          description: updatedAt ? new Date(updatedAt).toLocaleString() : '',
          sessionId,
        })),
        { placeHolder: chats.length === 0 ? 'There is no earlier chat' : 'Which chat?' },
      );
      if (chosen) await talk.openChat(chosen.sessionId);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async addSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const { document, selection } = editor;
    // The program reads the file from the disk.
    if (document.isDirty && !(await document.save())) return;
    await vscode.commands.executeCommand('netro.chat.focus');
    const talk = this.talk ?? (await this.begin());
    if (!talk) return;
    const [first, last] = [selection.start.line + 1, selection.end.line + 1];
    const name = vscode.workspace.asRelativePath(document.uri, false);
    const uri = document.uri.toString();
    if (selection.isEmpty) talk.attach({ name, uri });
    else if (first === last)
      talk.attach({ name: `${name}, line ${first}`, uri: `${uri}#L${first}` });
    else
      talk.attach({
        name: `${name}, lines ${first} to ${last}`,
        uri: `${uri}#L${first}:${last}`,
      });
  }

  /** The tokens and the cost of this project, in a window of its own. */
  async openUsage(): Promise<void> {
    if (this.usage) return this.usage.reveal();
    if (!this.talk && !(await this.begin())) return;
    const title = 'Tokens and Cost';
    const panel = vscode.window.createWebviewPanel('netro.usage', title, vscode.ViewColumn.Active);
    this.usage = panel;
    panel.iconPath = new vscode.ThemeIcon('graph');
    panel.onDidDispose(() => (this.usage = undefined));
    panel.webview.onDidReceiveMessage(() => void this.showUsage());
    fill(panel.webview, this.extension, 'usage', title);
    try {
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
    } catch {
      // Where there can be no other window, it stays a tab.
    }
  }

  private async showUsage(): Promise<void> {
    const { talk, folder } = this;
    if (!talk || !folder) return;
    this.used = talk.shown.used;
    const project = folder.name;
    const usage: Usage = await talk.usage().then(
      (found) => ({ project, ...found }),
      (error: unknown) => ({
        ...{ project, spent: [] },
        problem: error instanceof Error ? error.message : String(error),
      }),
    );
    void this.usage?.webview.postMessage(usage);
  }

  /** The setup asks for a key, so it is in a terminal and not here. */
  setup(): void {
    const command = vscode.workspace.getConfiguration('netro').get<string>('command') || 'netro';
    const terminal = vscode.window.createTerminal({
      name: 'Netro Code',
      shellPath: command,
      shellArgs: ['code', '--setup'],
      ...(this.folder && { cwd: this.folder.uri }),
    });
    terminal.show();
    const watch = vscode.window.onDidCloseTerminal((closed) => {
      if (closed !== terminal) return;
      watch.dispose();
      void this.newChat();
    });
  }

  close(): Promise<void> | undefined {
    clearTimeout(this.timer);
    return this.talk?.close();
  }
}

let view: ChatView | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const changes = new Changes();
  const chat = new ChatView(context.extensionUri, changes);
  view = chat;
  const on = (name: string, does: () => unknown) =>
    vscode.commands.registerCommand(`netro.${name}`, does);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(scheme, changes),
    vscode.workspace.onDidCloseTextDocument((document) => changes.forget(document)),
    vscode.workspace.onDidChangeTextDocument(() => chat.countUnsaved()),
    vscode.workspace.onDidSaveTextDocument(() => chat.countUnsaved()),
    vscode.window.registerWebviewViewProvider('netro.chat', chat),
    on('newChat', () => chat.newChat()),
    on('openChat', () => chat.openChat()),
    on('addSelection', () => chat.addSelection()),
    on('setup', () => chat.setup()),
    on('usage', () => chat.openUsage()),
  );
}

export const deactivate = () => view?.close();
