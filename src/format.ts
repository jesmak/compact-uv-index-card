/** Formatters kept by language and options, as making one is slow and a chart asks for its own on every pointer move. */
const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

export function numberFormat(language: string | undefined, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
    const key = `${language} ${JSON.stringify(options)}`;
    let format = numbers.get(key);
    if (!format) {
        format = new Intl.NumberFormat(language, options);
        numbers.set(key, format);
    }
    return format;
}

export function dateFormat(language: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${language} ${JSON.stringify(options)}`;
    let format = dates.get(key);
    if (!format) {
        format = new Intl.DateTimeFormat(language, options);
        dates.set(key, format);
    }
    return format;
}
