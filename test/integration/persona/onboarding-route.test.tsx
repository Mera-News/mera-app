// The onboarding route's handleComplete: the one landing after the wizard, and after a re-login to a
// finished device.
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import Onboarding from '@/app/logged-in/onboarding';
import { setSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';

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

const mockLand = jest.fn();
jest.mock('@/components/custom/onboarding/onboarding-landing', () => ({ land: () => mockLand() }));

it('lands through the onboarding landing (Feed, see onboarding-landing.test) and starts a feed sync past the debounce', async () => {
  const trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('ran');
  await setSetting('cached_user_id', 'user-1');
  await render(<Onboarding />);
  await waitFor(() => expect(finish).toBeDefined());

  finish?.();

  expect(mockLand).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalledWith('/logged-in/app_container/world');
  expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });
  trigger.mockRestore();
});
