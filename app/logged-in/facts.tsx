// Old route: the Facts list is the About you page now. Kept so old links and restored screens
// land there.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function LegacyRoute() {
  return <PageRedirect page="profile" />;
}
