import { Link, Popover } from '@sckyzo/cosmos-react';
import { BookOpen, CircleHelp } from 'lucide-react';
import { IconTip } from '../../components/IconTip';
import { useConfig, WIKI } from '../../config';
import { HELP, type Help, type HelpId } from './help';

/** The "?" beside the title of a section: what it is for, its keys, and its place in the wiki. */
export function SectionHelp({ id, title }: { id: HelpId; title: string }) {
  const { wikiUrl } = useConfig();
  const { text, keys, wiki }: Help = HELP[id];
  const name = `Help, ${title}`;
  return (
    <Popover>
      <IconTip content={name}>
        <Popover.Trigger
          aria-label={name}
          className="focus-visible:focus-indicator inline-flex size-6 items-center justify-center rounded text-(--color-text-secondary)"
        >
          <CircleHelp aria-hidden className="size-4" />
        </Popover.Trigger>
      </IconTip>
      <Popover.Content aria-label={name} width="w-[min(20rem,calc(100vw-2rem))]">
        <div className="flex flex-col gap-2 text-sm">
          <p>{text}</p>
          {keys.length > 0 && (
            <p className="text-xs text-(--color-text-secondary)">
              In config.json: <code className="break-words">{keys.join(', ')}</code>
            </p>
          )}
          {wikiUrl !== null && (
            <Link
              href={wikiUrl + wiki.slice(WIKI.length)}
              external
              className="inline-flex items-center gap-1"
            >
              <BookOpen aria-hidden className="size-4" /> Read more in the wiki
            </Link>
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
}
