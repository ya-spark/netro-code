import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columns } from './lib/csv.js';
import { readParts } from './lib/import.js';

test('quotes', () => {
  assert.deepEqual(columns('7,"Bolt, long",12'), ['7', 'Bolt, long', '12']);
  assert.deepEqual(columns('8,"Pipe 2"" wide",3'), ['8', 'Pipe 2" wide', '3']);
  assert.deepEqual(columns('"",a,""'), ['', 'a', '']);
});
test('as before', () => {
  assert.deepEqual(columns('1,,3'), ['1', '', '3']);
  assert.deepEqual(readParts('id,name,count\n7,"Bolt, long",12\n8,Nut,1\n'), [
    { id: '7', name: 'Bolt, long', count: '12' },
    { id: '8', name: 'Nut', count: '1' },
  ]);
});
