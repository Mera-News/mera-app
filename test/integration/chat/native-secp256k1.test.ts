// The module's secp256k1 is lent to the client only after it proves itself, and whatever it does wrong
// later, the envelope still opens through JS.
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { lendNativeSecp256k1, lendNativeX25519, REDPILL_NATIVE } from '@/lib/app-host';
import {
  bytesToHex,
  decryptContent,
  encryptContent,
  setNativeSecp256k1,
  setNativeX25519,
  type E2EEContext,
} from '@/lib/e2ee/e2ee-crypto';

const mockLookup = jest.fn<unknown, [string]>();
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (name: string) => mockLookup(name),
}));

type Secp256k1 = (secret: Uint8Array, publicKey: Uint8Array) => Uint8Array;

const secret = new Uint8Array(32).fill(7);
const ctx = {
  modelPubKeyHex: bytesToHex(secp256k1.getPublicKey(secret, false).slice(1)),
  algo: 'ecdsa',
} as E2EEContext;
const roundTrip = () => decryptContent(encryptContent('Rotterdam', ctx), secret, 'ecdsa');
const point: Secp256k1 = (s, p) => secp256k1.getSharedSecret(s, p, false);

function phoneHas(fn: Secp256k1): jest.Mock {
  const native = jest.fn(fn);
  mockLookup.mockImplementation((name) => (name === 'MeraX25519' ? { secp256k1: native } : null));
  return native;
}

afterEach(() => {
  setNativeSecp256k1(null);
  setNativeX25519(null);
  mockLookup.mockReset();
  jest.restoreAllMocks();
});

// Turning it on is a decision, taken after the test on real phones: change this line with the constant.
it('ships switched off', () => {
  expect(REDPILL_NATIVE).toBe(false);
});

it('never looks at the module while it is off', () => {
  const native = phoneHas(point);
  lendNativeSecp256k1(false);
  expect(roundTrip()).toBe('Rotterdam');
  expect(mockLookup).not.toHaveBeenCalled();
  expect(native).not.toHaveBeenCalled();
});

it('follows REDPILL_NATIVE when index.js calls it', () => {
  phoneHas(point);
  lendNativeSecp256k1();
  expect(mockLookup.mock.calls.length > 0).toBe(REDPILL_NATIVE);
});

it('leaves X25519 native when the secp256k1 library cannot load', () => {
  const nativeX25519 = jest.fn(x25519.getSharedSecret);
  const nativeSecp256k1 = jest.fn(() => {
    throw new Error('secp256k1 failed');
  });
  mockLookup.mockReturnValue({ x25519: nativeX25519, secp256k1: nativeSecp256k1 });
  lendNativeX25519();
  lendNativeSecp256k1(true);
  nativeX25519.mockClear();
  nativeSecp256k1.mockClear();
  expect(roundTrip()).toBe('Rotterdam');
  expect(nativeSecp256k1).not.toHaveBeenCalled();
  const near = { modelPubKeyHex: bytesToHex(ed25519.getPublicKey(secret)), algo: 'ed25519' } as E2EEContext;
  expect(decryptContent(encryptContent('Porto', near), secret)).toBe('Porto');
  expect(nativeX25519).toHaveBeenCalledTimes(2);
});

it('uses the phone for both seal and open once the Wycheproof vector matches', () => {
  const native = phoneHas(point);
  lendNativeSecp256k1(true);
  expect(native).toHaveBeenCalledTimes(1);
  expect(roundTrip()).toBe('Rotterdam');
  // The message's own public key and shared point, then the shared point again to open.
  expect(native).toHaveBeenCalledTimes(4);
});

const wrong: [string, Secp256k1][] = [
  ['a wrong point', () => secp256k1.getPublicKey(secret, false)],
  [
    'the right x with the wrong y',
    (s, p) => {
      const answer = point(s, p);
      answer[64] ^= 1;
      return answer;
    },
  ],
  ['a short answer', (s, p) => point(s, p).slice(0, 64)],
  ['an all-zero answer', () => new Uint8Array(65)],
  ['no answer', () => undefined as never],
  [
    'a throw',
    () => {
      throw new Error('secp256k1 failed');
    },
  ],
];

it.each(wrong)('registers nothing after %s to the vector', (_name, fn) => {
  const native = phoneHas(fn);
  expect(() => lendNativeSecp256k1(true)).not.toThrow();
  expect(native).toHaveBeenCalledTimes(1);
  native.mockClear();
  expect(roundTrip()).toBe('Rotterdam');
  expect(native).not.toHaveBeenCalled();
});

it.each([
  ['the module', null],
  ['its secp256k1', { x25519: jest.fn() }],
])('stays silent on a build without %s', (_name, module) => {
  mockLookup.mockReturnValue(module);
  const logs = (['log', 'warn', 'error'] as const).map((m) => jest.spyOn(console, m).mockClear());
  expect(() => lendNativeSecp256k1(true)).not.toThrow();
  expect(roundTrip()).toBe('Rotterdam');
  logs.forEach((log) => expect(log).not.toHaveBeenCalled());
});

// A wrong point in the right form is not in this list: only the vector can catch it.
it.each(wrong.slice(2))('falls back to JS on %s after registration', (_name, fn) => {
  const native = phoneHas(point);
  lendNativeSecp256k1(true);
  native.mockClear();
  native.mockImplementation(fn);
  expect(roundTrip()).toBe('Rotterdam');
  expect(native).toHaveBeenCalledTimes(3);
});
