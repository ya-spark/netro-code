/** The members of the club, by name. */
export function listMembers(all, { active = true } = {}) {
  return all
    .filter((member) => !active || member.active)
    .sort((a, b) => a.name.localeCompare(b.name));
}
