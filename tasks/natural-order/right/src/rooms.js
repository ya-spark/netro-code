const { compare } = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** The rooms of a building, in the order in which people read them. */
export function listRooms(rooms, { free = false } = {}) {
  return rooms
    .filter((room) => !free || room.bookedBy === undefined)
    .sort((a, b) => compare(a.name, b.name));
}

export const names = (rooms) => listRooms(rooms).map(({ name }) => name);
