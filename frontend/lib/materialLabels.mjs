// In German, names ending in a sibilant take an apostrophe instead of an added s.
export function possessiveName(name, locale) {
    const text = name.trim()
    return locale.toLowerCase().startsWith('de')
        ? text + (/(?:[sxzß]|ce)$/iu.test(text) ? '’' : 's')
        : text + '’s'
}
