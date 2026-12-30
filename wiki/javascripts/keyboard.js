/* global document$ -- of the theme: the page, once it is there and each time another takes its place */
// What the theme leaves out for a keyboard and a screen reader, in what it adds to each page.
document$.subscribe(() => {
  // A table or a block of code wider than its page scrolls sideways: the arrows can scroll it once it
  // takes the focus. What is inside may change width alone, when the fonts come.
  const BOXES = '.md-typeset__scrollwrap, .md-code__content';
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const box = target.closest(BOXES);
      if (!box) continue;
      if (box.scrollWidth > box.clientWidth) box.tabIndex = 0;
      else box.removeAttribute('tabindex');
    }
  });
  // The buttons of a block of code are in a nav with no name: they are not a menu.
  const tidy = () => {
    for (const box of document.querySelectorAll(BOXES)) {
      for (const part of [box, ...box.children]) sizes.observe(part);
    }
    for (const nav of document.querySelectorAll('.md-code__nav')) nav.role = 'none';
  };
  tidy();
  const content = document.querySelector('.md-content');
  if (content) new MutationObserver(tidy).observe(content, { childList: true, subtree: true });
});
