const members = new Map();

export const save = (member) => members.set(member.id, member);
export const find = (id) => members.get(id);
