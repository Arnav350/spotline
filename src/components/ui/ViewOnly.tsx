import type { ReactNode } from 'react';
import { useIsViewer } from '../../store/showStore';

// Locks every input, dropdown and button inside it for people who can only view the show.
export function ViewOnly({ children }: { children: ReactNode }) {
  return <fieldset className="view-only" disabled={useIsViewer()}>{children}</fieldset>;
}
