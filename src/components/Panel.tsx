import { Card } from '@sckyzo/cosmos-react';
import { useId, type ReactNode } from 'react';

/**
 * A titled card, a region named by its title. `flush`: no padding for the body. `fill`: as tall as
 * its grid cell.
 */
export function Panel({
  title,
  sub,
  action,
  flush,
  fill,
  children,
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  fill?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={fill === true ? 'h-full' : undefined}>
      <Card padding="none" className={fill === true ? 'h-full' : undefined}>
        <Card.Header>
          <div className="flex w-full items-start justify-between gap-3">
            <div>
              <h2 id={id} className="text-base font-semibold">
                {title}
              </h2>
              {sub !== undefined && <p className="text-sm text-(--color-text-secondary)">{sub}</p>}
            </div>
            {action}
          </div>
        </Card.Header>
        {flush === true ? children : <Card.Body>{children}</Card.Body>}
      </Card>
    </section>
  );
}
