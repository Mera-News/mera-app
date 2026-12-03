// What OnboardingFlow hands each page. The flow owns the page order, the top bar (back, dots, Skip),
// the floating Continue (a step sets its action through useContinue, flow/continue.ts), the news
// pages, Back, and the finish; an ask step owns its question, its options and its own writes.
import type { OnboardingNews } from './deps';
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
    /** For a step with inline news (country, follow): false while its news group is
     *  still loading, so Continue stays off until the fetching is done too. */
    newsSettled?: boolean;
}

export interface NotificationsStepProps extends StepProps {
    /** Ends onboarding with the chosen local hours (0 to 23). */
    onFinish: (hours: number[]) => void;
}
