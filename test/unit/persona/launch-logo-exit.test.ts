import { launchLogoExit } from '@/components/custom/auth/launch-logo-exit';

describe('launchLogoExit', () => {
  it('flies to the Mera button only when the button will show', () => {
    expect(launchLogoExit('on', true)).toBe('fly');
  });

  it('fades in place on Free, where there is no button to land on', () => {
    expect(launchLogoExit('off', true)).toBe('fade');
  });

  it('fades in place while Mera AI is unknown, because the button stays hidden until it is on', () => {
    expect(launchLogoExit('unknown', true)).toBe('fade');
  });

  it('never moves when motion is off (Lite or Reduce Motion)', () => {
    expect(launchLogoExit('on', false)).toBe('fade');
  });
});
