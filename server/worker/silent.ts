import { PACK_NAMES } from '../../src/data/actionNames';
import { isOwnSilence } from './packs';
import type { PlanPack } from './reads';

/** No answer of `pack` to act on, and why, as an entry says it. */
export type Silent = {
  silent: string;
  pack: PlanPack;
  /** Nothing says yet that the site has the pack: it is not why a plan was late. */
  isUnproven?: true;
};

/**
 * No answer of `pack`. `silent`, when the client gave it, is a line of the log, unless BBUI or its
 * account is why.
 */
export const silentOf = (pack: PlanPack, silent = ''): Silent => ({
  pack,
  silent: isOwnSilence(silent) ? silent : `${PACK_NAMES[pack]} did not answer`,
});
