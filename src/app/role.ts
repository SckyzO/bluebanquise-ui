import { createContext, useContext } from 'react';

// The demo user: who the pack audit trails name for every action.
export const USER = 'jdoe';

export type Role = 'viewer' | 'operator' | 'admin';

export type RoleContextValue = { role: Role; setRole: (role: Role) => void; canAct: boolean };

export const RoleContext = createContext<RoleContextValue | null>(null);

export function useRole(): RoleContextValue {
  const value = useContext(RoleContext);
  if (!value) throw new Error('useRole must be used inside a RoleProvider');
  return value;
}
