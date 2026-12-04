// Download all finished while the app was away: one local notification, nothing sent anywhere. It goes
// the way downloadService's do (a scheduled-now local notification, no inbox row), and only when the
// reader already allowed notifications. Best effort: iOS may suspend the app before the downloads end.
import i18next from 'i18next';

/** True when a notification was posted; false when permission is missing or posting failed. */
export async function notifyAllLanguagesReady(): Promise<boolean> {
  try {
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') return false;
    await Notifications.scheduleNotificationAsync({
      identifier: 'language-models-ready',
      content: { title: i18next.t('languageDownloads.allReady'), data: { type: 'language-models-ready' } },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}
