import { createContext, useContext, useMemo } from 'react';
import { useSession } from '../auth/session-context';
import { BagsApi } from '../api/bags-api';
import { createBagsService, BagsService } from './bags-service';

const BagsContext = createContext<BagsService | null>(null);
export function BagsProvider({ children }: React.PropsWithChildren) {
  const { session, api } = useSession();
  const service = useMemo(() => session ? createBagsService(new BagsApi(api), session.memberId, () => api.selectedHousehold()) : null, [api, session?.memberId]);
  return <BagsContext.Provider value={service}>{children}</BagsContext.Provider>;
}
export function useBags(): BagsService { const service=useContext(BagsContext); if(!service) throw new Error('Sign in to open bags'); return service; }
