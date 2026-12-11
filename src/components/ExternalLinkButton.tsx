import { Button, toast } from '@sckyzo/cosmos-react';
import { ExternalLink } from 'lucide-react';

/** A deep link: the POC opens nothing, it shows where the tool would open. */
export function ExternalLinkButton({ label, url }: { label: string; url: string }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={ExternalLink}
      iconPosition="end"
      onClick={() => toast(label, { description: `Would open ${url}` })}
    >
      {label}
    </Button>
  );
}
