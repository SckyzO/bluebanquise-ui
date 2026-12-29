import { Card } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import { useId, type ReactNode, type RefObject } from 'react';

/**
 * A titled card, a region named by its title. `icon`: drawn before the title. `help`: a help mark,
 * or the views of the card, drawn right after it. `flush`: no padding for the body. `fill`: as tall as its cell.
 * `wrap`: the action goes under the title where the two do not fit side by side. `heading`: the
 * title, for a script that gives it the focus.
 */
export function Panel({
  title,
  icon: Icon,
  sub,
  help,
  action,
  flush,
  fill,
  wrap,
  heading,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  sub?: ReactNode;
  help?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  fill?: boolean;
  wrap?: boolean;
  heading?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={fill === true ? 'h-full' : undefined}>
      <Card padding="none" className={fill === true ? 'flex h-full flex-col' : undefined}>
        <Card.Header>
          <div
            className={`flex w-full items-start justify-between gap-3 ${wrap === true ? 'flex-wrap' : ''}`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {Icon !== undefined && <Icon aria-hidden className="size-4 shrink-0" />}
                <h2 ref={heading} id={id} className="text-base font-semibold">
                  {title}
                </h2>
                {help !== undefined && <span className="flex items-center">{help}</span>}
              </div>
              {sub !== undefined && <p className="text-sm text-(--color-text-secondary)">{sub}</p>}
            </div>
            {/* The title gives way to the action, never the other way: a badge stays on one line. */}
            {action !== undefined && <div className="shrink-0">{action}</div>}
          </div>
        </Card.Header>
        {flush === true ? children : <Card.Body>{children}</Card.Body>}
      </Card>
    </section>
  );
}
