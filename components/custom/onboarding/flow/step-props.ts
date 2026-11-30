// What OnboardingFlow hands each step. The flow owns the step order, the top bar (back, dots,
// counter, Next or Skip), the news area under the step, Back, and the finish; a step owns its
// question, its suggestions and its own writes.
import type { OnboardingNews } from './deps';
import type { OnboardingCounts } from './onboarding-step';

export interface StepProps {
    userId: string;
    counts: OnboardingCounts;
    /** The running news list, for steps that read it (Follow's hints read the shown headlines). */
    news: OnboardingNews;
    /** Move to the next step (Country's arrow; Facts and Follow use the top bar's Next). */
    onDone: () => void;
}

export interface MeetMeraProps {
    onStart: () => void;
}

export interface NotificationsStepProps extends StepProps {
    /** Ends onboarding with the chosen local hours (0 to 23). */
    onFinish: (hours: number[]) => void;
}
