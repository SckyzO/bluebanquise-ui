// The header button that gives the page the whole window. The choice stays in the reader's browser;
// overrides/main.html applies it before the first paint. Icons: Lucide, unfold and fold-horizontal.
(() => {
  const KEY = 'bbui-wiki.width';
  const FULL = 'bbui-full';
  const icon = (arrows) =>
    `<svg xmlns="http://www.w3.org/2000/svg" class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v2M12 8v2M12 14v2M12 20v2${arrows}"/></svg>`;
  const WIDEN = icon('M16 12h6M8 12H2M19 15l3-3-3-3M5 9l-3 3 3 3');
  const NARROW = icon('M2 12h6M22 12h-6M19 9l-3 3 3 3M5 15l3-3-3-3');
  const root = document.documentElement;

  const header = document.querySelector('.md-header__inner');
  if (!header) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'md-header__button md-icon bbui-width';
  const show = () => {
    const full = root.classList.contains(FULL);
    button.innerHTML = full ? NARROW : WIDEN;
    button.title = full ? 'Back to the normal width' : 'Use the whole window';
    button.setAttribute('aria-label', button.title);
  };
  button.addEventListener('click', () => {
    const full = root.classList.toggle(FULL);
    try {
      localStorage.setItem(KEY, full ? 'full' : 'normal');
    } catch {
      // No storage: the choice lasts as long as the page.
    }
    show();
  });
  show();
  header.insertBefore(button, header.querySelector('.md-header__option, .md-search'));
})();
