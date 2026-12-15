import { Button, toast } from '@sckyzo/cosmos-react';
import { ExternalLink } from 'lucide-react';

/** A deep link: the POC opens nothing, it shows where the tool would open. */
export function ExternalLinkButton({
  label,
  url,
  'aria-label': ariaLabel,
}: {
  label: string;
  url: string;
  /** A name for the button when the page holds several with the same label. */
  'aria-label'?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={ariaLabel}
      icon={ExternalLink}
      iconPosition="end"
      onClick={() => toast(label, { description: `Would open ${url}` })}
    >
      {label}
    </Button>
  );
}
