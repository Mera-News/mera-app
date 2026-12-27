// What a setup step's screen takes, on setup or in an app sheet. It owns its question, options and writes.
import type { OnboardingNews } from './deps';
import type { HotTopics } from './hot-topics';
import type { OnboardingCounts } from './onboarding-step';

export interface StepProps {
    userId: string;
    counts: OnboardingCounts;
    /** The derived news groups, for the step that shows a follow's news. */
    news: OnboardingNews;
    /** Which of the two fact pages this is; absent (read as 1) on every other step. */
    nth?: 1 | 2;
    /** Move to the next page. A step calls it only after its own save resolved. */
    onDone: () => void;
    /** The hottest stories to follow, asked once the country's headlines are in (follow pages read it). */
    hotTopics?: HotTopics;
}

export interface NotificationsStepProps extends StepProps {
    /** Ends onboarding with the chosen local hours (0 to 23). */
    onFinish: (hours: number[]) => void;
}
