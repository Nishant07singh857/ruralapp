import * as React from 'react'

/**
 * नदी-बही verdict vakya (papa final 2026-12-12, correction applied):
 * one big sentence at the top of every work-panel home — value in
 * serif tabular numerals, then the sentence in plain words. Clean
 * open layout: NO ruled paper, NO dotted ledger rows, NO book grid.
 * Whitespace carries the hierarchy; one neem→haldi rekha (signal in
 * रात Board dark) and an optional din-ka-hisaab hairline footer.
 * Status is always word + colour, never colour alone.
 */
export function WorkVerdict({
  eyebrow,
  value,
  sentence,
  sub,
  hisaab,
  action,
}: {
  /** Panel name, e.g. "दुकान · Pharmacy" (existing i18n title). */
  eyebrow: React.ReactNode
  /** The big number/amount — real data only, tabular serif. */
  value: React.ReactNode
  /** Rest of the sentence, e.g. "request इंतज़ार में हैं". */
  sentence: React.ReactNode
  sub?: React.ReactNode
  /** Din ka hisaab footer line, where apt. */
  hisaab?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <section aria-label={typeof eyebrow === 'string' ? eyebrow : undefined} className="pt-6 pb-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex min-w-0 items-center gap-4">
          <span className="nadi-seal" aria-hidden="true">स्व</span>
          <p className="nadi-eyebrow">{eyebrow}</p>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <h1 className="nadi-verdict mt-6">
        <span className="tabular-nums">{value}</span>{' '}
        <span>{sentence}</span>
      </h1>
      {sub ? <p className="nadi-sub mt-3 max-w-2xl">{sub}</p> : null}
      <div className="nadi-rekha mt-7" aria-hidden="true" />
      {hisaab ? <p className="nadi-hisaab mt-6">{hisaab}</p> : null}
      <p className="nadi-mantra" aria-hidden="true">सेवा ही हिसाब है</p>
    </section>
  )
}
