export const localeCookie = 'studiosync_locale';

export function isSupportedLocale(value: unknown): value is 'de' | 'en' {
    return value === 'de' || value === 'en';
}
