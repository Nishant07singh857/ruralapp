// Decoder for the generated values-only dictionary modules in
// ./compact/ (see scripts/compact-i18n.mjs). Values are aligned to
// the English key order and joined by newline; empty segment = key not
// translated in this pack, \u0002 = a real empty-string translation.

export const COMPACT_SEP = '\n'
export const COMPACT_EMPTY = '\u0002'

export function decodeCompactDict(
  values: string,
  enKeys: readonly string[],
): Record<string, string> {
  const parts = values.split(COMPACT_SEP)
  const dict: Record<string, string> = {}
  for (let i = 0; i < enKeys.length && i < parts.length; i++) {
    const v = parts[i]
    if (v === '') continue
    dict[enKeys[i]] = v === COMPACT_EMPTY ? '' : v
  }
  return dict
}
