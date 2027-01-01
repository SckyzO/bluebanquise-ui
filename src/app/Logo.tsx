/**
 * The logo, beside the name of the app, which is what a screen reader reads. The same drawing is in
 * icon.svg for the tab, and in wiki/images/icon.svg and overrides/.icons/bbui.svg for the wiki.
 */
export function Logo({ className = 'size-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden>
      <path className="fill-[#00A9D0] dark:fill-[#32D5F5]" d="M2 20 8 10l2 .4L16.5 1l5 11L13 20Z" />
      <path
        className="fill-[#1553CB] dark:fill-[#7194FF]"
        d="M13 20l3-5.5 2 1L23 8l4 6.2 2.8-.9L34 20Z"
      />
      <path
        className="fill-[#0036CA] dark:fill-[#5583FF]"
        fillRule="evenodd"
        d="M2 22h32l-4 5H6Zm8 2.5a1.25 1.25 0 1 0-2.5 0 1.25 1.25 0 1 0 2.5 0ZM6 29h24l-4 5H10Zm6.5 2.5a1.25 1.25 0 1 0-2.5 0 1.25 1.25 0 1 0 2.5 0Z"
      />
    </svg>
  );
}
