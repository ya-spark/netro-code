#!/usr/bin/env node
// Written so that an old Node.js can read it too, and say what is wrong.
const major = Number(process.versions.node.split('.')[0]);
if (major < 24) {
  console.error(`Netro needs Node.js 24 or later. This is ${process.versions.node}.`);
  process.exit(1);
}
const { main } = await import('../dist/netro.js');
process.exitCode = await main(process.argv.slice(2));
