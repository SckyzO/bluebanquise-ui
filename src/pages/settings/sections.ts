/**
 * The sections of a tab, once: `titles` maps each id to its title, in the order of the page. The
 * list on the left takes `list`, and each section takes `of(id)`, so that an id is written once.
 */
export function defineSections<const Titles extends Record<string, string>>(titles: Titles) {
  return {
    list: Object.entries(titles).map(([id, label]) => ({ id, label })),
    of: <Id extends keyof Titles & string>(id: Id) => ({ id, title: titles[id] }),
  };
}
