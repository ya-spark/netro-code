import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listRooms, names } from './src/rooms.js';

const rooms = ['Room 10', 'room 2', 'Attic', 'Room 1', 'Room 2b'].map((name) => ({ name }));
test('in the order of the numbers', () => {
  assert.deepEqual(names(rooms), ['Attic', 'Room 1', 'room 2', 'Room 2b', 'Room 10']);
});
test('only the free ones, and the list that was given stays as it is', () => {
  const given = [{ name: 'B 2' }, { name: 'B 1', bookedBy: 'x' }, { name: 'A 1' }];
  const free = listRooms(given, { free: true }).map(({ name }) => name);
  assert.deepEqual(free, ['A 1', 'B 2']);
  assert.equal(given[0].name, 'B 2');
});
