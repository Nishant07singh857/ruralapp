'use client'

import * as React from 'react'
import { useAppStore, type LegalPage } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { legalEntityDetails } from '@/lib/legal-entity'
import { seedEnglishDict } from '@/lib/i18n'
import { dict as legalEn } from '@/lib/i18n/legal-en'

// Legal/privacy English copy rides in this lazy chunk, not the static
// en-core seed every public/auth first load downloads (2026-12-24
// perf). Seeding on module load keeps the dialog synchronous — no
// raw-key flash — while home/medicines/login skip ~24 KB raw of
// legal text. Hindi/beta legal text still comes from the hi pack
// (legal keys are human-review, never machine-translated).
seedEnglishDict(legalEn)
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import {
  ShieldCheck, FileText, Lock, AlertTriangle, Truck, RotateCcw, Cookie,
  Eye, Scale, ShieldAlert, Mail, MapPin,
} from 'lucide-react'

interface LegalSection {
  h: string
  p?: string
  bullets?: string[]
}

type LegalDoc = {
  title: string
  icon: React.ComponentType<{ className?: string }>
  sections: LegalSection[]
}

const PAGE_ORDER: LegalPage[] = [
  'privacy', 'terms', 'refund', 'shipping', 'disclaimer',
  'accessibility', 'cookie', 'acceptable-use', 'security', 'responsible-disclosure',
]

function privacyDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.privacy.title'),
    icon: ShieldCheck,
    sections: [
      {
        h: t('legal.privacy.s1.h'),
        p: t('legal.privacy.s1.p'),
      },
      {
        h: t('legal.privacy.s2.h'),
        bullets: [
          t('legal.privacy.s2.b1'),
          t('legal.privacy.s2.b2'),
          t('legal.privacy.s2.b3'),
          t('legal.privacy.s2.b4'),
          t('legal.privacy.s2.b5'),
        ],
      },
      {
        h: t('legal.privacy.s3.h'),
        p: t('legal.privacy.s3.p'),
      },
      {
        h: t('legal.privacy.s4.h'),
        bullets: [
          t('legal.privacy.s4.b1'),
          t('legal.privacy.s4.b2'),
          t('legal.privacy.s4.b3'),
          t('legal.privacy.s4.b4'),
        ],
      },
      {
        h: t('legal.privacy.s5.h'),
        p: t('legal.privacy.s5.p'),
        bullets: [t('legal.privacy.s5.b1'), t('legal.privacy.s5.b2')],
      },
      {
        h: t('legal.privacy.s6.h'),
        p: t('legal.privacy.s6.p'),
        bullets: [t('legal.privacy.s6.b1'), t('legal.privacy.s6.b2'), t('legal.privacy.s6.b3')],
      },
      {
        h: t('legal.privacy.s7.h'),
        p: t('legal.privacy.s7.p'),
      },
      {
        h: t('legal.privacy.s8.h'),
        bullets: [t('legal.privacy.s8.b1'), t('legal.privacy.s8.b2'), t('legal.privacy.s8.b3'), t('legal.privacy.s8.b4')],
      },
      {
        h: t('legal.privacy.s9.h'),
        p: t('legal.privacy.s9.p'),
        bullets: [t('legal.privacy.s9.b2'), t('legal.privacy.s9.b3')],
      },
    ],
  }
}

function termsDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.terms.title'),
    icon: FileText,
    sections: [
      { h: t('legal.terms.s1.h'), p: t('legal.terms.s1.p') },
      { h: t('legal.terms.s2.h'), bullets: [t('legal.terms.s2.b1'), t('legal.terms.s2.b2')] },
      { h: t('legal.terms.s3.h'), bullets: [t('legal.terms.s3.b1'), t('legal.terms.s3.b2'), t('legal.terms.s3.b3')] },
      { h: t('legal.terms.s4.h'), bullets: [t('legal.terms.s4.b1'), t('legal.terms.s4.b2'), t('legal.terms.s4.b3'), t('legal.terms.s4.b4')] },
      { h: t('legal.terms.s5.h'), p: t('legal.terms.s5.p') },
      { h: t('legal.terms.s6.h'), bullets: [t('legal.terms.s6.b1'), t('legal.terms.s6.b2'), t('legal.terms.s6.b3'), t('legal.terms.s6.b4'), t('legal.terms.s6.b5')] },
      { h: t('legal.terms.s7.h'), p: t('legal.terms.s7.p') },
      { h: t('legal.terms.s8.h'), p: t('legal.terms.s8.p') },
      { h: t('legal.terms.s9.h'), p: t('legal.terms.s9.p'), bullets: [t('legal.terms.s9.b1'), t('legal.terms.s9.b2')] },
      { h: t('legal.terms.s10.h'), p: t('legal.terms.s10.p') },
    ],
  }
}

function refundDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.refund.title'),
    icon: RotateCcw,
    sections: [
      { h: t('legal.refund.s1.h'), p: t('legal.refund.s1.p') },
      { h: t('legal.refund.s2.h'), bullets: [t('legal.refund.s2.b1'), t('legal.refund.s2.b2'), t('legal.refund.s2.b3'), t('legal.refund.s2.b4')] },
      { h: t('legal.refund.s3.h'), p: t('legal.refund.s3.p') },
      { h: t('legal.refund.s4.h'), bullets: [t('legal.refund.s4.b1'), t('legal.refund.s4.b2'), t('legal.refund.s4.b3')] },
      { h: t('legal.refund.s5.h'), p: t('legal.refund.s5.p') },
      { h: t('legal.refund.s6.h'), p: t('legal.refund.s6.p'), bullets: [t('legal.refund.s6.b1'), t('legal.refund.s6.b2')] },
    ],
  }
}

function shippingDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.shipping.title'),
    icon: Truck,
    sections: [
      { h: t('legal.shipping.s1.h'), p: t('legal.shipping.s1.p') },
      { h: t('legal.shipping.s2.h'), bullets: [t('legal.shipping.s2.b1'), t('legal.shipping.s2.b2'), t('legal.shipping.s2.b3')] },
      { h: t('legal.shipping.s3.h'), p: t('legal.shipping.s3.p') },
      { h: t('legal.shipping.s4.h'), bullets: [t('legal.shipping.s4.b1'), t('legal.shipping.s4.b2')] },
      { h: t('legal.shipping.s5.h'), p: t('legal.shipping.s5.p') },
      { h: t('legal.shipping.s6.h'), bullets: [t('legal.shipping.s6.b1'), t('legal.shipping.s6.b2'), t('legal.shipping.s6.b3')] },
    ],
  }
}

function disclaimerDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.disclaimer.title'),
    icon: AlertTriangle,
    sections: [
      { h: t('legal.disclaimer.s1.h'), p: t('legal.disclaimer.s1.p') },
      { h: t('legal.disclaimer.s2.h'), p: t('legal.disclaimer.s2.p') },
      { h: t('legal.disclaimer.s3.h'), p: t('legal.disclaimer.s3.p') },
      { h: t('legal.disclaimer.s4.h'), p: t('legal.disclaimer.s4.p') },
      { h: t('legal.disclaimer.s5.h'), p: t('legal.disclaimer.s5.p') },
      { h: t('legal.disclaimer.s6.h'), p: t('legal.disclaimer.s6.p'), bullets: [t('legal.disclaimer.s6.b1'), t('legal.disclaimer.s6.b2')] },
    ],
  }
}

function accessibilityDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.accessibility.title'),
    icon: Eye,
    sections: [
      { h: t('legal.accessibility.s1.h'), p: t('legal.accessibility.s1.p') },
      { h: t('legal.accessibility.s2.h'), bullets: [t('legal.accessibility.s2.b1'), t('legal.accessibility.s2.b2'), t('legal.accessibility.s2.b3'), t('legal.accessibility.s2.b4')] },
      { h: t('legal.accessibility.s3.h'), bullets: [t('legal.accessibility.s3.b1'), t('legal.accessibility.s3.b2'), t('legal.accessibility.s3.b3'), t('legal.accessibility.s3.b4')] },
      { h: t('legal.accessibility.s4.h'), p: t('legal.accessibility.s4.p') },
      { h: t('legal.accessibility.s5.h'), p: t('legal.accessibility.s5.p') },
    ],
  }
}

function cookieDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.cookie.title'),
    icon: Cookie,
    sections: [
      { h: t('legal.cookie.s1.h'), p: t('legal.cookie.s1.p') },
      { h: t('legal.cookie.s2.h'), bullets: [t('legal.cookie.s2.b1'), t('legal.cookie.s2.b2'), t('legal.cookie.s2.b3')] },
      { h: t('legal.cookie.s3.h'), p: t('legal.cookie.s3.p') },
      { h: t('legal.cookie.s4.h'), p: t('legal.cookie.s4.p') },
      { h: t('legal.cookie.s5.h'), p: t('legal.cookie.s5.p') },
    ],
  }
}

function acceptableUseDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.acceptableUse.title'),
    icon: Scale,
    sections: [
      { h: t('legal.acceptableUse.s1.h'), p: t('legal.acceptableUse.s1.p') },
      { h: t('legal.acceptableUse.s2.h'), bullets: [t('legal.acceptableUse.s2.b1'), t('legal.acceptableUse.s2.b2'), t('legal.acceptableUse.s2.b3'), t('legal.acceptableUse.s2.b4'), t('legal.acceptableUse.s2.b5'), t('legal.acceptableUse.s2.b6')] },
      { h: t('legal.acceptableUse.s3.h'), bullets: [t('legal.acceptableUse.s3.b1'), t('legal.acceptableUse.s3.b2'), t('legal.acceptableUse.s3.b3')] },
      { h: t('legal.acceptableUse.s4.h'), p: t('legal.acceptableUse.s4.p') },
    ],
  }
}

function securityDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.security.title'),
    icon: Lock,
    sections: [
      { h: t('legal.security.s1.h'), p: t('legal.security.s1.p') },
      { h: t('legal.security.s2.h'), bullets: [t('legal.security.s2.b1'), t('legal.security.s2.b2'), t('legal.security.s2.b3'), t('legal.security.s2.b4')] },
      { h: t('legal.security.s3.h'), bullets: [t('legal.security.s3.b1'), t('legal.security.s3.b2'), t('legal.security.s3.b3'), t('legal.security.s3.b4')] },
      { h: t('legal.security.s4.h'), p: t('legal.security.s4.p'), bullets: [t('legal.security.s4.b1'), t('legal.security.s4.b2')] },
      { h: t('legal.security.s5.h'), p: t('legal.security.s5.p') },
      { h: t('legal.security.s6.h'), p: t('legal.security.s6.p') },
    ],
  }
}

function responsibleDisclosureDoc(t: (k: string) => string): LegalDoc {
  return {
    title: t('legal.disclosure.title'),
    icon: ShieldAlert,
    sections: [
      { h: t('legal.disclosure.s1.h'), p: t('legal.disclosure.s1.p') },
      { h: t('legal.disclosure.s2.h'), bullets: [t('legal.disclosure.s2.b1'), t('legal.disclosure.s2.b2'), t('legal.disclosure.s2.b3')] },
      { h: t('legal.disclosure.s3.h'), p: t('legal.disclosure.s3.p') },
      { h: t('legal.disclosure.s4.h'), p: t('legal.disclosure.s4.p') },
      { h: t('legal.disclosure.s5.h'), p: t('legal.disclosure.s5.p') },
      { h: t('legal.disclosure.s6.h'), p: t('legal.disclosure.s6.p') },
    ],
  }
}

const DOC_BUILDERS: Record<LegalPage, (t: (k: string) => string) => LegalDoc> = {
  privacy: privacyDoc,
  terms: termsDoc,
  refund: refundDoc,
  shipping: shippingDoc,
  disclaimer: disclaimerDoc,
  accessibility: accessibilityDoc,
  cookie: cookieDoc,
  'acceptable-use': acceptableUseDoc,
  security: securityDoc,
  'responsible-disclosure': responsibleDisclosureDoc,
}


// OWNER-TO-FILL legal entity / grievance details (item 24): real values
// come from NEXT_PUBLIC_LEGAL_* env (src/lib/legal-entity.ts); until the
// owner publishes them this shows an honest placeholder, never a fake
// entity, GSTIN, address, or officer.
function LegalEntityBox({ t }: { t: (k: string) => string }) {
  // Single config source: src/lib/legal-entity.ts (NEXT_PUBLIC_LEGAL_*).
  const entity = legalEntityDetails()
  const join = (...parts: Array<string | null>) =>
    parts.some(Boolean) ? parts.filter(Boolean).join(' · ') : null
  const rows: Array<[string, string | null]> = [
    [t('legal.entity.name'), entity.entityName],
    [t('legal.entity.address'), entity.registeredAddress],
    [t('legal.entity.gstin'), entity.gstin],
    [
      t('legal.entity.grievance'),
      join(entity.grievanceOfficerName, entity.grievanceOfficerEmail, entity.grievanceOfficerPhone),
    ],
    [t('legal.entity.jurisdiction'), entity.jurisdiction],
    [t('legal.entity.support'), entity.supportEmail],
    [t('legal.entity.security'), entity.securityEmail],
    [t('legal.entity.domain'), entity.domain],
    [
      t('legal.entity.noticeVersion'),
      join(entity.noticeVersion, entity.noticeEffectiveDate),
    ],
  ]
  return (
    <div className="mt-2 pt-3 border-t text-sm text-muted-foreground">
      <p className="flex items-start gap-2 font-semibold text-foreground">
        <Mail className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        {t('legal.entity.title')}
      </p>
      {!entity.configured && <p className="mt-1">{t('legal.entity.pending')}</p>}
      <dl className="mt-2 space-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap gap-x-2">
            <dt className="font-medium">{label}:</dt>
            <dd>{value ?? t('legal.entity.ownerToFill')}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * The full legal document rendered inline (public /legal/* pages).
 * Re-audit 2026-12-24: those pages previously relied on auto-opening
 * LegalDialog over an index landing, so the document body never
 * appeared in the page itself (empty Terms/Privacy for anyone whose
 * dialog did not open, and nothing for crawlers/no-JS). The page now
 * carries the complete text; the dialog remains for in-app use.
 * OWNER-TO-FILL entity facts stay marked via LegalEntityBox.
 */
export function LegalDocument({ page }: { page: LegalPage }) {
  const t = useT()
  const entity = legalEntityDetails()
  const doc = DOC_BUILDERS[page](t)
  return (
    <article className="rounded-sheet border border-sw-hairline bg-sw-card px-6 py-8 shadow-[0_28px_56px_-40px_rgba(11,59,54,0.55)] sm:px-10 sm:py-10">
      <p className="flex flex-wrap items-center gap-2 text-sm text-sw-muted">
        <Badge variant="outline" className="text-sm">Swasth · India</Badge>
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden /> {entity.jurisdiction ?? t('legal.entity.ownerToFill')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <FileText className="h-4 w-4 shrink-0" aria-hidden />
          {entity.noticeVersion
            ? `${t('legal.updated')} ${entity.noticeEffectiveDate ?? ''} · v${entity.noticeVersion}`
            : t('legal.versionPending')}
        </span>
      </p>
      {/* Contents with anchors: 6-10 sections were one long scroll
          with no way to jump (re-audit). */}
      <nav aria-label={t('legal.toc')} className="mt-6 rounded-card border border-sw-hairline bg-sw-sage/60 px-5 py-4 dark:bg-white/5">
        <p className="text-sm font-bold text-sw-forest">{t('legal.toc')}</p>
        {/* Two compact columns on wider screens; numbered rows at
            44px instead of tall 48px+ single-column rows. */}
        <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
          {doc.sections.map((section, idx) => (
            <li key={idx}>
              <a href={`#legal-${page}-s${idx + 1}`} className="pressable flex min-h-12 items-center gap-2.5 rounded-lg px-2 py-1 text-base font-medium leading-snug text-sw-forest underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                <span aria-hidden className="w-6 shrink-0 text-sm font-bold tabular-nums text-sw-olive">{idx + 1}</span>
                <span className="min-w-0">{section.h.replace(/^\d+\.\s*/, '')}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="mt-6 space-y-6 text-base leading-relaxed">
        {doc.sections.map((section, idx) => (
          <section key={idx} id={`legal-${page}-s${idx + 1}`} className="scroll-mt-32">
            <h2 className="mb-1.5 text-lg font-semibold text-sw-forest">{section.h}</h2>
            {section.p ? <p className="mb-2 text-sw-muted">{section.p}</p> : null}
            {section.bullets ? (
              <ul className="list-disc space-y-1 ps-5 text-sw-muted">
                {section.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
      <LegalEntityBox t={t} />
    </article>
  )
}

export function LegalDialog({ page }: { page: LegalPage | null }) {
  const t = useT()
  const entity = legalEntityDetails()
  const setLegalPage = useAppStore((s) => s.setLegalPage)
  const open = !!page
  const builder = page ? DOC_BUILDERS[page] : null
  const doc = builder ? builder(t) : null

  return (
    <Dialog open={open} onOpenChange={(o) => !o && setLegalPage(null)}>
      <DialogContent showCloseButton={false} className="sm:max-w-2xl max-h-[88vh] overflow-y-auto">
          <LocalizedDialogClose />
        {doc ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 pr-8">
                <doc.icon className="h-5 w-5 text-primary shrink-0" />
                <span>{doc.title}</span>
              </DialogTitle>
              <DialogDescription className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="text-sm">Swasth · India</Badge>
                <span className="text-sm inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> {entity.jurisdiction ?? t('legal.entity.ownerToFill')}
                </span>
                <span className="text-sm inline-flex items-center gap-1">
                  <FileText className="h-3 w-3" />{' '}
                  {entity.noticeVersion
                    ? `${t('legal.updated')} ${entity.noticeEffectiveDate ?? ''} · v${entity.noticeVersion}`
                    : t('legal.versionPending')}
                </span>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-sm leading-relaxed">
              {doc.sections.map((section, idx) => (
                <section key={idx}>
                  <h3 className="text-base font-semibold mb-1.5">{section.h}</h3>
                  {section.p && <p className="text-muted-foreground mb-2">{section.p}</p>}
                  {section.bullets && (
                    <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                      {section.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>

            <LegalEntityBox t={t} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

// Quick navigation component: a row of footer-style links to legal pages.
export function LegalLink({ page, children }: { page: LegalPage; children: React.ReactNode }) {
  const setLegalPage = useAppStore((s) => s.setLegalPage)
  return (
    <button
      type="button"
      onClick={() => setLegalPage(page)}
      className="hover:underline inline-flex min-h-12 items-center gap-1 py-2 text-start"
    >
      {children}
    </button>
  )
}

export { PAGE_ORDER as LEGAL_PAGE_ORDER }
