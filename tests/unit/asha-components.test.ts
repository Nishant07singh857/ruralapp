// ASHA component tests (audit B-C4 / P2 Batch C): the critical ASHA
// journey surfaces — danger result pill, yes/no checklist, vitals
// field, primary action, error/empty blocks, sync banner initial
// state — rendered with react-dom/server in the existing node
// environment (no Testing Library/jsdom in the tree, no new deps).
// Interaction (click) still needs a DOM environment; these pin the
// rendered contract: role/aria, 48px+ touch floors, word+colour
// result signalling, disabled state.
import { describe, expect, it } from 'vitest'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  EmptyBlock,
  ErrorBlock,
  NumberField,
  PrimaryButton,
  ResultPill,
  SecondaryButton,
  SyncBanner,
  YesNo,
} from '@/components/app/asha/ui'

const render = (el: React.ReactElement) => renderToStaticMarkup(el)
const h = React.createElement
const noop = () => {}

describe('ResultPill (danger result: word + colour, never colour alone)', () => {
  it('renders each result with its colour class and a text label', () => {
    const red = render(h(ResultPill, { result: 'RED' }))
    expect(red).toContain('bg-destructive')
    expect(red).toMatch(/>[^<]{2,}</) // visible word, not just a dot
    expect(render(h(ResultPill, { result: 'YELLOW' }))).toContain('bg-amber-400')
    expect(render(h(ResultPill, { result: 'GREEN' }))).toContain('bg-sw-forest')
  })

  it('unknown/missing result renders nothing instead of a fake GREEN', () => {
    expect(render(h(ResultPill, { result: null }))).toBe('')
    expect(render(h(ResultPill, { result: 'PURPLE' }))).toBe('')
  })

  it('keeps the 48px touch/read floor', () => {
    expect(render(h(ResultPill, { result: 'RED' }))).toContain('min-h-12')
  })
})

describe('YesNo checklist (danger signs)', () => {
  it('exposes a labelled group with aria-pressed reflecting the answer', () => {
    const yes = render(h(YesNo, { value: true, onChange: noop, label: 'Bleeding?' }))
    expect(yes).toContain('role="group"')
    expect(yes).toContain('aria-label="Bleeding?"')
    expect(yes.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(yes.match(/aria-pressed="false"/g)).toHaveLength(1)
    const unanswered = render(h(YesNo, { value: null, onChange: noop, label: 'Bleeding?' }))
    expect(unanswered.match(/aria-pressed="false"/g)).toHaveLength(2)
  })

  it('both options are big tap targets (min-h-14)', () => {
    const html = render(h(YesNo, { value: false, onChange: noop, label: 'Fever?' }))
    expect(html.match(/min-h-14/g)).toHaveLength(2)
  })
})

describe('NumberField (vitals entry)', () => {
  it('label wraps the input; numeric keyboard by default, decimal on request', () => {
    const bp = render(h(NumberField, { label: 'Systolic', value: '120', onChange: noop }))
    expect(bp).toContain('Systolic')
    expect(bp).toContain('type="number"')
    expect(bp).toContain('inputMode="numeric"')
    expect(bp).toContain('value="120"')
    const temp = render(h(NumberField, { label: 'Temp', value: '', onChange: noop, inputMode: 'decimal' }))
    expect(temp).toContain('inputMode="decimal"')
  })
})

describe('Primary/Secondary actions', () => {
  it('primary is a real button, min-h-14, disabled passes through', () => {
    const html = render(h(PrimaryButton, { onClick: noop, children: 'Save visit' }))
    expect(html).toContain('<button')
    expect(html).toContain('type="button"')
    expect(html).toContain('min-h-14')
    expect(html).toContain('Save visit')
    expect(render(h(PrimaryButton, { disabled: true, children: 'Save' }))).toMatch(/\sdisabled(=""|\s|>)/)
  })

  it('secondary keeps min-h-12 floor', () => {
    expect(render(h(SecondaryButton, { onClick: noop, children: 'Back' }))).toContain('min-h-12')
  })
})

describe('Error/Empty/Sync states', () => {
  it('ErrorBlock is an alert with a retry button', () => {
    const html = render(h(ErrorBlock, { onRetry: noop }))
    expect(html).toContain('role="alert"')
    expect(html).toContain('<button')
  })

  it('EmptyBlock shows title and optional body', () => {
    const html = render(h(EmptyBlock, { title: 'No households', body: 'Add the first one' }))
    expect(html).toContain('No households')
    expect(html).toContain('Add the first one')
  })

  it('SyncBanner initial render (no storage in node) is a status, not a crash or fake alert', () => {
    const html = render(h(SyncBanner))
    expect(html).toContain('role="status"')
    expect(html).not.toContain('role="alert"')
  })
})
