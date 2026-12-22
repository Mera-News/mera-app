import { getCalendars, getLocales } from 'expo-localization';

/** A local calendar day as YYYY-MM-DD. */
export function isoDay(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 0 = Sunday. On a phone this is usually the phone calendar's first weekday: Hermes is unlikely to
 *  have Intl.Locale week data. Where the engine has it, the app language's week in the phone's region
 *  wins ("en" in Britain starts on Monday). Monday when neither answers. */
export function firstDayOfWeek(language: string): number {
    try {
        const region = getLocales()[0]?.regionCode ?? undefined;
        const loc = new Intl.Locale(language, region ? { region } : {}) as Intl.Locale & {
            getWeekInfo?: () => { firstDay: number };
            weekInfo?: { firstDay: number };
        };
        const first = (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay;
        if (first) return first % 7;
    } catch {
        // no Intl.Locale on this engine
    }
    const phone = getCalendars()[0]?.firstWeekday; // 1 = Sunday
    return phone ? (phone - 1) % 7 : 1;
}

/** One month as weeks of 7 cells, each a day of the month or null (padding). */
export function monthWeeks(y: number, m: number, firstDay: number): (number | null)[][] {
    const lead = (new Date(y, m, 1).getDay() - firstDay + 7) % 7;
    const days = new Date(y, m + 1, 0).getDate();
    const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
    while (cells.length % 7) cells.push(null);
    return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** The weekday column order, as dates of a known week (1 Jan 2023 was a Sunday). */
export function weekdayDates(firstDay: number): Date[] {
    return Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + ((firstDay + i) % 7)));
}
