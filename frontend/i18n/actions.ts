'use server';

import { cookies } from 'next/headers';
import { isSupportedLocale, localeCookie } from './locale';

export async function setLocale(locale: string) {
    if (!isSupportedLocale(locale)) {
        throw new Error('Unsupported locale');
    }

    const store = await cookies();
    store.set(localeCookie, locale, {
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: 'lax',
    });
}
