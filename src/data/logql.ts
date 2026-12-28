// The one place that writes LogQL, from the selector and the labels of the site.
import type { LogsConfig } from '../config';
import { formatMatchers } from './matchers';

/** The matchers of the site in braces, for the names of the units. */
export const selectorText = (logs: LogsConfig): string => `{${formatMatchers(logs.selector)}}`;
