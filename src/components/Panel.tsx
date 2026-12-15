import { Card } from '@sckyzo/cosmos-react';
import { useId, type ReactNode } from 'react';
import { ScrollRegion } from './ScrollRegion';

/**
 * A titled card, a region named by its title. `help`: a help mark drawn right after the title.
 * `flush`: no padding for the body. `fill`: as tall as its cell. `scroll`, which only applies with `fill`: the body scrolls
 * inside the card, in a named region.
 */
export function Panel({
  title,
  sub,
  help,
  action,
  flush,
  fill,
  scroll,
  children,
}: {
  title: string;
  sub?: ReactNode;
  help?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  fill?: boolean;
  scroll?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const scrolls = fill === true && scroll === true;
  return (
    <section
      aria-labelledby={id}
      className={fill === true ? (scrolls ? 'h-full min-h-0 flex-1' : 'h-full') : undefined}
    >
      <Card
        padding="none"
        className={fill === true ? (scrolls ? 'flex h-full flex-col' : 'h-full') : undefined}
      >
        <Card.Header>
          <div className="flex w-full items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id={id} className="text-base font-semibold">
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
        {flush === true ? (
          children
        ) : (
          <Card.Body className={scrolls ? 'flex min-h-0 flex-1 flex-col' : undefined}>
            {scrolls ? (
              <ScrollRegion label={`${title}, scrollable`}>{children}</ScrollRegion>
            ) : (
              children
            )}
          </Card.Body>
        )}
      </Card>
    </section>
  );
}
