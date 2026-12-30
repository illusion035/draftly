export type Lang = 'bg' | 'en'
export const LANGS: Lang[] = ['bg', 'en']

let lang: Lang = 'bg'
/** Main and renderer each keep their own copy, both set from the saved setting. */
export const setLang = (next: Lang): void => { lang = next }
/** Both languages sit side by side at every use, so neither can be forgotten. Call it when showing, never in a module constant. */
export const tr = (bg: string, en: string): string => (lang === 'en' ? en : bg)
/** For constants: store the pair, call tr(...pair) when showing. */
export type Pair = [bg: string, en: string]
export const locale = () => (lang === 'en' ? 'en-GB' : 'bg-BG')
