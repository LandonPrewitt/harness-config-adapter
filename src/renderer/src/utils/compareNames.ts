// Reuse the locale rules across every comparison in large lists.
export const compareNames = new Intl.Collator(undefined, { sensitivity: 'base' }).compare
