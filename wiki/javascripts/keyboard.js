/* global document$ -- of the theme: the page, once it is there and each time another takes its place */
// What the theme leaves out for a keyboard and a screen reader, in what it adds to each page.
document$.subscribe(() => {
  // A table wider than its page scrolls sideways: the arrows can scroll it once it takes the focus.
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
      else target.removeAttribute('tabindex');
    }
  });
  // The buttons of a block of code are in a nav with no name: they are not a menu.
  const tidy = () => {
    for (const wrap of document.querySelectorAll('.md-typeset__scrollwrap')) sizes.observe(wrap);
    for (const nav of document.querySelectorAll('.md-code__nav')) nav.role = 'none';
  };
  tidy();
  const content = document.querySelector('.md-content');
  if (content) new MutationObserver(tidy).observe(content, { childList: true, subtree: true });
});
