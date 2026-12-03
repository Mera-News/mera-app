/** "1.7 GB" in the app language; megabytes under a gigabyte. */
export function formatModelSize(bytes: number, language: string): string {
    const gb = bytes >= 1e9;
    const value = gb ? bytes / 1e9 : bytes / 1e6;
    try {
        return new Intl.NumberFormat(language, {
            style: 'unit',
            unit: gb ? 'gigabyte' : 'megabyte',
            unitDisplay: 'short',
            maximumFractionDigits: gb ? 1 : 0,
        }).format(value);
    } catch {
        // shortcut: a runtime without Intl units falls back to plain digits, when Hermes lacks them on a target
        return `${value.toLocaleString(language, { maximumFractionDigits: gb ? 1 : 0 })} ${gb ? 'GB' : 'MB'}`;
    }
}
