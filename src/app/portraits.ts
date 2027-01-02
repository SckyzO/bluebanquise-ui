// The portraits of the demo's accounts: the context that the demo fills when it starts. A live site
// does not give it, and keeps the initials.
import { createContext, useContext } from 'react';
import { useAvatar } from './avatar';
import { useRole } from './role';

/** The address of each portrait, by user name. */
export type Portraits = ReadonlyMap<string, string>;

export const PortraitsContext = createContext<Portraits>(new Map());

/**
 * Gives the picture to put in the avatar of a user, or undefined for their initials. In the demo,
 * the photo that the reader has set in Profile takes the place of their portrait everywhere.
 */
export function usePortraitOf(): (user: string) => string | undefined {
  const portraits = useContext(PortraitsContext);
  const { user: reader } = useRole();
  const photo = useAvatar();
  return (user) => {
    const portrait = portraits.get(user);
    return portrait !== undefined && user === reader ? (photo ?? portrait) : portrait;
  };
}
