/** The rooms of a building, in the order in which people read them. */
export function listRooms(rooms, { free = false } = {}) {
  return rooms.filter((room) => !free || room.bookedBy === undefined).sort();
}

export const names = (rooms) => listRooms(rooms).map(({ name }) => name);
