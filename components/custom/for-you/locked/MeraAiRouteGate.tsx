// Wraps a pushed For You screen (a fact, the fact list, an interest feed) that needs Mera AI: while it
// is off the route sends the reader back to For You, which is the locked screen. Unknown lets it
// through, like every other Mera AI check (the gateway refuses a Free account by itself).
import React from 'react';

import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';

export default function MeraAiRouteGate({ children }: { children: React.ReactNode }) {
  if (useMeraAi() === 'off') return <PageRedirect page="feed" />;
  return <>{children}</>;
}
