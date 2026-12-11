import { createContext, useContext } from 'react';

export type Role = 'viewer' | 'operator' | 'admin';

export type RoleContextValue = { role: Role; setRole: (role: Role) => void; canAct: boolean };

export const RoleContext = createContext<RoleContextValue | null>(null);

export function useRole(): RoleContextValue {
  const value = useContext(RoleContext);
  if (!value) throw new Error('useRole must be used inside a RoleProvider');
  return value;
}
