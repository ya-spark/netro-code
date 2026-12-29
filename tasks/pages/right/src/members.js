/** One page of the members of the club, by name. */
export function listMembers(all, { active = true, page = 1, size = 20 } = {}) {
  const members = all
    .filter((member) => !active || member.active)
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    members: members.slice((page - 1) * size, page * size),
    page,
    pages: Math.max(1, Math.ceil(members.length / size)),
  };
}
