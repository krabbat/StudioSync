import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { isSupportedLocale, localeCookie } from './locale';

export default getRequestConfig(async () => {
    const store = await cookies();
    const preferredLocale = store.get(localeCookie)?.value;
    const locale = isSupportedLocale(preferredLocale) ? preferredLocale : 'de';

    return {
        locale,
        messages: (await import(`../messages/${locale}.json`)).default,
        timeZone: 'Europe/Berlin',
    };
});
