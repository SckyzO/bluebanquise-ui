import { Fragment, type ReactNode } from 'react';

/**
 * A text whose sets of nodes go on to the next line after a comma, inside brackets too: a set has no
 * space to break at. With `wrap-anywhere`, for a name longer than the line.
 */
export const breakable = (text: string): ReactNode =>
  text.split(',').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          ,<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
