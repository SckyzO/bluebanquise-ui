import { Button, IconButton, toast } from '@sckyzo/cosmos-react';
import { ExternalLink, type LucideIcon } from 'lucide-react';

/** `data-*` attributes, passed on to the button: a list can mark its rows' actions with them. */
type DataAttributes = { [name: `data-${string}`]: string | undefined };

/**
 * A deep link: the POC opens nothing, it shows where the tool would open. A ghost button with the
 * icon last by default; `secondary` draws it as the buttons beside it, the icon first. With an
 * `icon`, an outline icon-only button named `aria-label`, or else `label`.
 */
export function ExternalLinkButton({
  label,
  url,
  variant = 'ghost',
  icon: Icon,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  ...data
}: {
  label: string;
  url: string;
  variant?: 'ghost' | 'secondary';
  /** Draws the button as this icon alone, outlined, in place of the label. */
  icon?: LucideIcon;
  /** A name for the button when the page holds several with the same label. */
  'aria-label'?: string;
  /** What describes the button: a `Tooltip` around it sets this one. */
  'aria-describedby'?: string;
} & DataAttributes) {
  const open = () => toast(label, { description: `Would open ${url}` });
  if (Icon) {
    return (
      <IconButton
        {...data}
        variant="outline"
        size="sm"
        aria-label={ariaLabel ?? label}
        aria-describedby={describedBy}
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
      size="sm"
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      icon={ExternalLink}
      iconPosition={variant === 'secondary' ? 'start' : 'end'}
      onClick={open}
    >
      {label}
    </Button>
  );
}
