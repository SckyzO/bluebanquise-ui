import { createElement, lazy, type ReactNode } from 'react';
import { PanelNotLoaded, type PanelProps } from './PanelNotLoaded';

/**
 * A panel whose code comes when it opens: the pages that have its button do not carry it. A failure
 * left to React would take the whole page away, since nothing in the app catches one.
 */
export const onDemand = <P extends PanelProps>(
  title: string,
  load: () => Promise<(props: P) => ReactNode>
) =>
  lazy<(props: P) => ReactNode>(() =>
    load().then(
      (panel) => ({ default: panel }),
      (error: unknown) => {
        // The panel's own code may have failed too, which the dialog cannot tell.
        console.error(error);
        return { default: (props: P) => createElement(PanelNotLoaded, { ...props, title }) };
      }
    )
  );
