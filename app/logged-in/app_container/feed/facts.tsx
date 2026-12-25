// The Facts screen is gone: every fact is a card on For you > About you.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function FactsScreenRoute() {
  return <PageRedirect page="profile" />;
}
