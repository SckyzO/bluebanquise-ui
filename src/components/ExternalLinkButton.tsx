import { Button, IconButton } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import { ACTION_ICONS } from './actionIcons';
import { useOpenLink } from '../app/openLink';

/** `data-*` attributes, passed on to the button: a list can mark its rows' actions with them. */
type DataAttributes = { [name: `data-${string}`]: string | undefined };

/**
 * A deep link to a tool, or nothing when its `url` is null: the site has not set that link. A ghost
 * button with the icon last by default; `secondary` draws it as the buttons beside it, the icon
 * first, and so does `isInHead`, with the size of the head of a page. With an `icon`, an outline icon-only button named `aria-label`, or else `label`, with a
 * tooltip that says `tooltip`, or else that name.
 */
export function ExternalLinkButton({
  label,
  url,
  isInHead = false,
  variant = isInHead ? 'secondary' : 'ghost',
  icon: Icon,
  tooltip,
  'aria-label': ariaLabel,
  ...data
}: {
  label: string;
  url: string | null;
  /** A name for the button when the page holds several with the same label. */
  'aria-label'?: string;
} & (
  | {
      variant?: 'ghost' | 'secondary';
      /** Among the buttons of the head of a page (PageHead). */
      isInHead?: boolean;
      icon?: undefined;
      tooltip?: undefined;
    }
  | {
      variant?: undefined;
      isInHead?: undefined;
      /** Draws the button as this icon alone, outlined, in place of the label. */
      icon: LucideIcon;
      /** What the tooltip says of the icon button; the button's name by default. */
      tooltip?: string;
    }
) &
  DataAttributes) {
  const openLink = useOpenLink();
  if (url === null) return null;
  const open = () => openLink(label, url);
  if (Icon) {
    return (
      <IconButton
        {...data}
        variant="outline"
        size="sm"
        aria-label={ariaLabel ?? label}
        tooltip={tooltip ?? true}
        onClick={open}
      >
        <Icon aria-hidden />
      </IconButton>
    );
  }
  return (
    <Button
      {...data}
      variant={variant}
      size={isInHead ? 'md' : 'sm'}
      aria-label={ariaLabel}
      icon={ACTION_ICONS.openTool}
      iconPosition={variant === 'secondary' ? 'start' : 'end'}
      onClick={open}
    >
      {label}
    </Button>
  );
}
