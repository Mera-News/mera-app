// App Review 2.3.10: nothing an iPhone shows may name Google Play or Android.
import fs from 'fs';
import path from 'path';

const DIR = path.resolve(__dirname, '../../../../lib/locales');
// Shown only on Android (platform or Android-only result checks at their call sites).
const ANDROID_ONLY = new Set([
  'auth.phoneUnsupportedAndroid',
  'meraProtocol.androidVersion',
  'manageData.keeps.signInRecordAndroid',
  'manageData.keeps.planPlayStore',
  'manageData.deleteAccountHintPlayStore',
  'subscription.billedPlayStore',
  'subscription.invoicesPlayStore',
  'subscription.restoreFailedPlayStore',
  'subscription.redeemAndroidTitle',
  'subscription.redeemAndroidBody',
  'consent.deviceNotice.playIntegrity',
  'backup.drivePlayServices',
  // The iPhone's ask panel shows browser.ask.app instead.
  'browser.ask.googlePlay',
]);
const OTHER = /Google\s?Play|Play\s?Store|Android|Андроид|أندرويد|اندروید|एंड्रॉ|अँड्रॉ|অ্যান্ড্র|安卓|アンドロイド|안드로이드|แอนดรอยด์|אנדרואיד|આન્ડ્ર|ஆண்ட்ர|ఆండ్ర|ಆಂಡ್ರ/i;

function walk(node: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(node).flatMap(([k, v]) =>
    v && typeof v === 'object' ? walk(v as Record<string, unknown>, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)] as [string, string]],
  );
}

describe('copy an iPhone can show', () => {
  const files = fs.readdirSync(DIR).filter((f) => /^[a-z]{2}(-[A-Z]{2})?\.json$/.test(f));

  it.each(files)('%s names no other platform', (file) => {
    const bad = walk(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))
      .filter(([k, v]) => !ANDROID_ONLY.has(k) && OTHER.test(v))
      .map(([k, v]) => `${k}: ${v}`);
    expect(bad).toEqual([]);
  });
});
