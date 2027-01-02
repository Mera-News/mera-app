// The trial was started on setup's own page: it leads on to Profile even while the plan still reads as Free.
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';

const TRIAL_KEY = 'onboarding_trial_started';

export async function readTrialStartedHere(): Promise<boolean> {
    try {
        return (await getSetting(TRIAL_KEY)) !== null;
    } catch {
        return false;
    }
}

export async function writeTrialStartedHere(): Promise<void> {
    try {
        await setSetting(TRIAL_KEY, 'true');
    } catch {
        logger.warn('[onboarding] trial start not noted');
    }
}

export async function clearTrialStartedHere(): Promise<void> {
    try {
        await deleteSetting(TRIAL_KEY);
    } catch {
        logger.warn('[onboarding] trial mark not cleared');
    }
}
