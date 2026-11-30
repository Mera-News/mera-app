// Screen 06, Meet Mera: the live mark, one line in her voice and "Let's start". The flow warms the
// models and starts the persona load at mount (a failure there is silent), so nothing here waits on
// them and the button is never blocked.
import React from 'react';
import { useTranslation } from 'react-i18next';

import type { MeetMeraProps } from '../flow/step-props';
import MessageStep from './MessageStep';

export default function MeetMeraStep({ onStart }: MeetMeraProps) {
    const { t } = useTranslation();
    return (
        <MessageStep
            live
            line={t('onboarding.v2.meet.line')}
            button={t('onboarding.v2.meet.start')}
            onNext={onStart}
            testID="onboarding-meet"
            buttonTestID="onboarding-start"
        />
    );
}
