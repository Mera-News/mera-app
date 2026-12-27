// The onboarding route's onComplete: the one landing after the wizard, and after a re-login to a
// finished device.
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

import Onboarding from '@/app/logged-in/onboarding';
import { setSetting } from '@/lib/database/services/setting-service';

// The loading state's moving logo crashes under the reanimated mock (as in reauth-gate.test.tsx).
jest.mock('@/components/custom/auth/LaunchLogo', () => ({ __esModule: true, default: () => null }));
let finish: (() => void) | undefined;
jest.mock('@/components/custom/onboarding/OnboardingScreen', () => ({
  __esModule: true,
  default: ({ onComplete }: { onComplete: () => void }) => {
    finish = onComplete;
    return null;
  },
}));

const mockFinishLanding = jest.fn();
jest.mock('@/components/custom/onboarding/onboarding-landing', () => ({ finishLanding: () => mockFinishLanding() }));

it('lands through finishLanding (see onboarding-landing.test)', async () => {
  await setSetting('cached_user_id', 'user-1');
  await render(<Onboarding />);
  await waitFor(() => expect(finish).toBeDefined());

  finish?.();

  expect(mockFinishLanding).toHaveBeenCalledTimes(1);
});
