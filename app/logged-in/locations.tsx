// Old route: Profile > Places is gone. Kept so old links and restored screens
// land on Profile.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function LegacyRoute() {
  return <PageRedirect page="profile" />;
}
