import { Button, toast } from '@sckyzo/cosmos-react';
import { ExternalLink } from 'lucide-react';

/** `data-*` attributes, passed on to the button: a list can mark its rows' actions with them. */
type DataAttributes = { [name: `data-${string}`]: string | undefined };

/**
 * A deep link: the POC opens nothing, it shows where the tool would open. A ghost button with the
 * icon last by default; `secondary` draws it as the buttons beside it, the icon first.
 */
export function ExternalLinkButton({
  label,
  url,
  variant = 'ghost',
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  ...data
}: {
  label: string;
  url: string;
  variant?: 'ghost' | 'secondary';
  /** A name for the button when the page holds several with the same label. */
  'aria-label'?: string;
  /** What describes the button: a `Tooltip` around it sets this one. */
  'aria-describedby'?: string;
} & DataAttributes) {
  return (
    <Button
      {...data}
      variant={variant}
      size="sm"
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      icon={ExternalLink}
      iconPosition={variant === 'secondary' ? 'start' : 'end'}
      onClick={() => toast(label, { description: `Would open ${url}` })}
    >
      {label}
    </Button>
  );
}
