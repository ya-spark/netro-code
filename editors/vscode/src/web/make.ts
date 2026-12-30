type Part = Node | string | false | undefined;

/** An element of the page. Text stays text, so nothing in it can become HTML. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  about: Partial<HTMLElementTagNameMap[K]> = {},
  ...parts: Part[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), about);
  element.append(...parts.filter((part) => part !== undefined && part !== false));
  return element;
}
