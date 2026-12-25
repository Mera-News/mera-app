// The Feed algorithm screen is gone: its switch is on For you > Config.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function FeedAlgorithmScreenRoute() {
  return <PageRedirect page="config" />;
}
