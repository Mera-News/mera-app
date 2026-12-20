// Old route: the headline depth screen is gone. Kept so old links and a restored screen
// land on Profile instead of a missing route.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function HeadlineDepthRedirect() {
  return <PageRedirect page="profile" />;
}
