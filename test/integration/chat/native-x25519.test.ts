// The phone's own X25519 is lent to the client only after it proves itself, and whatever it does wrong
// later, the envelope still opens through JS.
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { lendNativeX25519 } from '@/lib/app-host';
import {
  bytesToHex,
  decryptContent,
  encryptContent,
  setNativeX25519,
  type E2EEContext,
} from '@/lib/e2ee/e2ee-crypto';

const mockLookup = jest.fn<unknown, [string]>();
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (name: string) => mockLookup(name),
}));

type X25519 = (secret: Uint8Array, publicKey: Uint8Array) => Uint8Array;

const secret = new Uint8Array(32).fill(7);
const ctx = {
  modelPubKeyHex: bytesToHex(ed25519.getPublicKey(secret)),
  algo: 'ed25519',
} as E2EEContext;
const roundTrip = () => decryptContent(encryptContent('Rotterdam', ctx), secret);

function phoneHas(fn: X25519 | null): jest.Mock {
  const native = jest.fn(fn ?? undefined);
  mockLookup.mockImplementation((name) =>
    name === 'MeraX25519' && fn ? { x25519: native } : null,
  );
  return native;
}

afterEach(() => {
  setNativeX25519(null);
  jest.restoreAllMocks();
});

it('uses the phone for both seal and open once the RFC 7748 vector matches', () => {
  const native = phoneHas(x25519.getSharedSecret);
  lendNativeX25519();
  expect(native).toHaveBeenCalledTimes(1);
  expect(roundTrip()).toBe('Rotterdam');
  expect(native).toHaveBeenCalledTimes(3);
});

const wrong: [string, X25519][] = [
  ['a wrong vector answer', () => new Uint8Array(32).fill(1)],
  ['a short answer', (s, p) => x25519.getSharedSecret(s, p).slice(0, 31)],
  ['an all-zero answer', () => new Uint8Array(32)],
  ['no answer', () => undefined as never],
  [
    'a throw',
    () => {
      throw new Error('X25519 failed');
    },
  ],
];

it.each(wrong)('registers nothing after %s to the vector', (_name, fn) => {
  const native = phoneHas(fn);
  expect(lendNativeX25519).not.toThrow();
  expect(native).toHaveBeenCalledTimes(1);
  native.mockClear();
  expect(roundTrip()).toBe('Rotterdam');
  expect(native).not.toHaveBeenCalled();
});

it('stays silent on a build without the module', () => {
  phoneHas(null);
  const logs = (['log', 'warn', 'error'] as const).map((m) => jest.spyOn(console, m).mockClear());
  expect(lendNativeX25519).not.toThrow();
  expect(roundTrip()).toBe('Rotterdam');
  logs.forEach((log) => expect(log).not.toHaveBeenCalled());
});

// A wrong 32-byte answer is not in this list: only the vector can catch it.
it.each(wrong.slice(1))('falls back to JS on %s after registration', (_name, fn) => {
  const native = phoneHas(x25519.getSharedSecret);
  lendNativeX25519();
  native.mockClear();
  native.mockImplementation(fn);
  expect(roundTrip()).toBe('Rotterdam');
  expect(native).toHaveBeenCalledTimes(2);
});
