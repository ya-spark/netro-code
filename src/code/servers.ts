import type { Gateways, Id, Scope } from '@netro-runtime/contracts';
import { isPluginError } from '@netro-runtime/plugin-sdk';
import type { NetroRuntime } from '@netro-runtime/core';
import { Problem } from './problem.js';
import type { Server, Setup } from './setup.js';

/** The one gateway of Netro Code, with the tools of every server the person added. */
const gatewayName = 'Servers';
export const keyName = (name: string) => `server:${name}`;

/** What a person typed after `/servers add`: a name, and then an address or a command. */
export function serverOf(words: string): Server {
  const [name = '', ...rest] = [...words.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    ([, double, single, plain]) => double ?? single ?? plain ?? '',
  );
  const [first = '', ...args] = rest;
  if (!/^[a-z0-9][a-z0-9-]{0,29}$/i.test(name) || first === '')
    throw new Problem(
      'Write such as /servers add docs https://example.com/mcp, or /servers add files npx -y some-server. The name can have letters, numbers and "-".',
    );
  if (!/^https?:/i.test(first)) return { name, command: first, args, tools: [] };
  if (args.length > 0 || !URL.canParse(first)) throw new Problem('That is not an address.');
  const { protocol, hostname, href } = new URL(first);
  // A key and what is asked would go over the network for anyone to read.
  if (protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname))
    throw new Problem('An address on another computer has to begin with https.');
  return { name, url: href, tools: [] };
}

/**
 * The MCP servers that the person added for all of their projects, such as a gateway of Netro. Each
 * use is asked about, as for a command. A project cannot bring any of its own.
 */
export class Servers {
  private readonly ids = new Map<string, string>();

  constructor(
    private readonly runtime: () => NetroRuntime,
    private readonly setup: () => Promise<Setup>,
  ) {}

  /** Tells the runtime of them. None is started before it is used. */
  async connect(scope: Scope, agentId: Id): Promise<void> {
    const setup = await this.setup();
    for (const server of setup.servers) await this.place(scope, server, setup);
    await this.give(scope, agentId);
  }

  private async place(scope: Scope, server: Server, setup: Setup): Promise<void> {
    const { connections } = this.runtime();
    const { name, tools } = server;
    const place =
      'url' in server ? { url: server.url } : { command: server.command, args: server.args };
    const id = await connections.add(scope, { name, ...place });
    this.ids.set(name, id);
    // Then a person can say "always" for one of them.
    for (const tool of tools) await connections.setEffect(scope, id, tool, 'run');
    const key = setup.keyOf(keyName(name));
    const gateways = await this.runtime().plugins.use('gateways');
    const gateway = (await gateways.list(scope)).find((one) => one.name === gatewayName);
    const before = gateway?.tools.find(({ pluginId }) => pluginId === id)?.signInId;
    const others = (gateway?.tools ?? []).filter(({ pluginId }) => pluginId !== id);
    const signInId = key === undefined ? undefined : await this.account(scope, id, key, before);
    await gateways.save(scope, {
      ...(gateway && { id: gateway.id }),
      name: gatewayName,
      tools: [...others, { pluginId: id, ...(signInId !== undefined && { signInId }) }],
    });
    // One with another key is not used any more.
    await connections.tidy(scope);
  }

  /** The same one as before if the key is the same, because what a person said "always" to is for it. */
  private async account(scope: Scope, id: string, key: string, before?: Id): Promise<Id> {
    const { connections } = this.runtime();
    const values = { Authorization: `Bearer ${key}` };
    const known = before && (await connections.keys(id, before).catch(() => undefined));
    return known && known['Authorization'] === values.Authorization
      ? before
      : connections.signIn(scope, id, values);
  }

  /** Lets the agent use those there are now, and no others. */
  private async give(scope: Scope, agentId: Id): Promise<void> {
    const { plugins, secrets } = this.runtime();
    const gateways = await plugins.use('gateways');
    const gateway = (await gateways.list(scope)).find((one) => one.name === gatewayName);
    if (!gateway) return;
    const ids = [...this.ids.values()];
    // The key of one that was removed while another project was open.
    for (const { pluginId } of gateway.tools) {
      const place = { workspaceId: scope.workspaceId, pluginId };
      if (!ids.includes(pluginId))
        for (const name of await secrets.names(place)) await secrets.delete({ ...place, name });
    }
    const tools = gateway.tools.filter(({ pluginId }) => ids.includes(pluginId));
    await gateways.save(scope, { ...gateway, tools });
    await (await plugins.use('agents')).update(scope, agentId, { gatewayIds: [gateway.id] });
  }

  /** What it offers. Starts it, and throws a problem that a person can read if it does not work. */
  async look(scope: Scope, name: string): Promise<string[]> {
    const { plugins } = this.runtime();
    const id = this.ids.get(name);
    if (id === undefined) throw new Problem(`There is no server "${name}".`);
    const gateways = await plugins.use('gateways');
    const signInId = (await gateways.list(scope))
      .flatMap(({ tools }) => tools)
      .find(({ pluginId }) => pluginId === id)?.signInId;
    try {
      const tools = await (await plugins.use('tools', id, signInId)).list();
      return tools.map((tool) => tool.name);
    } catch (error) {
      if (!isPluginError(error)) throw error;
      throw new Problem(error.message);
    }
  }

  /** For this project now, and for the others from their next start. */
  async add(scope: Scope, agentId: Id, server: Server, key?: string): Promise<string[]> {
    const { name } = server;
    let setup = await this.setup();
    if (setup.servers.some((one) => one.name === name))
      throw new Problem(`There is a server "${name}" already. /servers removes it.`);
    if (key !== undefined) setup = await setup.save({ keys: { [keyName(name)]: key } });
    try {
      await this.place(scope, server, setup);
      const tools = await this.look(scope, name);
      const { connections } = this.runtime();
      for (const tool of tools)
        await connections.setEffect(scope, this.ids.get(name)!, tool, 'run');
      await setup.save({ servers: [...setup.servers, { ...server, tools }] });
      return tools;
    } catch (error) {
      // One that does not work is not kept.
      await this.remove(scope, agentId, name);
      throw error;
    } finally {
      await this.give(scope, agentId);
    }
  }

  async remove(scope: Scope, agentId: Id, name: string): Promise<void> {
    const id = this.ids.get(name);
    if (id !== undefined) await this.runtime().connections.remove(scope, id);
    this.ids.delete(name);
    const setup = await this.setup();
    await setup.save({
      servers: setup.servers.filter((one) => one.name !== name),
      forget: [keyName(name)],
    });
    await this.give(scope, agentId);
  }
}

/** What a server gives back was written by others, so it is read without any tools first. */
export const fromOthers = (gateways: Gateways): Gateways => ({
  ...gateways,
  toolsFor: async (scope) =>
    (await gateways.toolsFor(scope)).map((tool) => ({ ...tool, untrusted: true })),
});
