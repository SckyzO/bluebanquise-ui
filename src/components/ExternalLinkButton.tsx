import { Button, toast } from '@sckyzo/cosmos-react';
import { ExternalLink } from 'lucide-react';

/** A deep link: the POC opens nothing, it shows where the tool would open. */
export function ExternalLinkButton({
  label,
  url,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
}: {
  label: string;
  url: string;
  /** A name for the button when the page holds several with the same label. */
  'aria-label'?: string;
  /** What describes the button: a `Tooltip` around it sets this one. */
  'aria-describedby'?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      icon={ExternalLink}
      iconPosition="end"
      onClick={() => toast(label, { description: `Would open ${url}` })}
    >
      {label}
    </Button>
  );
}
