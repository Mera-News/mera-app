// The Facts screen is gone: every fact is a card on For you > Profile.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function FactsScreenRoute() {
  return <PageRedirect page="profile" />;
}
