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
print(totals(readFileSync(file, 'utf8')), { sort: flags.includes('--sort') });
