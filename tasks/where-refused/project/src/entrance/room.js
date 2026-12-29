let inside = 0;

export const isFull = () => inside >= 80;
export const count = (change) => (inside += change);
