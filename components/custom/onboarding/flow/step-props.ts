// What OnboardingFlow hands each page. The flow owns the page order, the top bar (back, dots, Skip),
// the floating Continue (a step sets its action through useContinue, flow/continue.ts), the news
// pages, Back, and the finish; an ask step owns its question, its options and its own writes.
import type { OnboardingNews } from './deps';
import type { HotTopics } from './hot-topics';
import type { OnboardingCounts } from './onboarding-step';

export interface StepProps {
    userId: string;
    counts: OnboardingCounts;
    /** The derived news groups, for steps that read them ("I read" seeds its outlets from them). */
    news: OnboardingNews;
    /** Which of the two follow or fact pages this is; absent (read as 1) on every other step. */
    nth?: 1 | 2;
    /** Move to the next page. A step calls it only after its own save resolved. */
    onDone: () => void;
    /** For a step with inline news (country, follow): false until its news is on screen (cards, or an
     *  empty or failed group), so Continue stays hidden until then. */
    newsSettled?: boolean;
    /** The hottest stories to follow, asked once the country's headlines are in (follow pages read it). */
    hotTopics?: HotTopics;
}

export interface NotificationsStepProps extends StepProps {
    /** Ends onboarding with the chosen local hours (0 to 23). */
    onFinish: (hours: number[]) => void;
}
