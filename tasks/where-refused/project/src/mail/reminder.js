/** Sent two weeks before a membership has run out. */
export const reminder = ({ name, paidUntil }) =>
  `Dear ${name}, your membership ends on ${paidUntil}. After that the gate stays closed.`;
