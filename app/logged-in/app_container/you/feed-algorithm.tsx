// The Feed algorithm screen is gone: its switch is on For you > Profile.
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';

export default function FeedAlgorithmScreenRoute() {
  return <PageRedirect page="profile" />;
}
