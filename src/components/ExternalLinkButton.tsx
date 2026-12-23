import { Button, IconButton, Tooltip } from '@sckyzo/cosmos-react';
import { ExternalLink, type LucideIcon } from 'lucide-react';
import { useOpenLink } from '../app/openLink';

/** `data-*` attributes, passed on to the button: a list can mark its rows' actions with them. */
type DataAttributes = { [name: `data-${string}`]: string | undefined };

/**
 * A deep link to a tool, or nothing when its `url` is null: the site has not set that link. A ghost
 * button with the icon last by default; `secondary` draws it as the buttons beside it, the icon
 * first. With an `icon`, an outline icon-only button named `aria-label`, or else `label`, with a
 * tooltip that says `tooltip`, or else that name: Cosmos's `IconButton` draws no tooltip of its own.
 */
export function ExternalLinkButton({
  label,
  url,
  variant = 'ghost',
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
      icon?: undefined;
      tooltip?: undefined;
    }
  | {
      variant?: undefined;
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
    const name = ariaLabel ?? label;
    return (
      <Tooltip content={tooltip ?? name}>
        <IconButton {...data} variant="outline" size="sm" aria-label={name} onClick={open}>
          <Icon aria-hidden />
        </IconButton>
      </Tooltip>
    );
  }
  return (
    <Button
      {...data}
      variant={variant ?? 'ghost'}
      size="sm"
      aria-label={ariaLabel}
      icon={ExternalLink}
      iconPosition={variant === 'secondary' ? 'start' : 'end'}
      onClick={open}
    >
      {label}
    </Button>
  );
}
