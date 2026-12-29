#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { print } from '../src/print.js';
import { totals } from '../src/totals.js';

const words = process.argv.slice(2);
const flags = words.filter((word) => word.startsWith('--'));
const [file] = words.filter((word) => !word.startsWith('--'));
if (!file) {
  console.error('Give a file.');
  process.exit(1);
}
const found = totals(readFileSync(file, 'utf8'));
if (flags.includes('--json')) console.log(JSON.stringify(found));
else print(found, { sort: flags.includes('--sort') });
