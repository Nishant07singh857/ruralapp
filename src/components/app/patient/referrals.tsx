'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import {
  Gift,
  Copy,
  Share2,
  MessageCircle,
  Users,
  CheckCircle2,
  Award,
  Wallet,
  TrendingUp,
  Loader2,
  Sparkles,
  Info,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { toast } from 'sonner'
import { EmptyArt, ListSearch, ShowMore, StatHero, fmtDate, safeNumber, statusLabel, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface ReferralStats {
  total: number
  registered: number
  eligible: number
  rewarded: number
  totalEarned: number
}

interface ReferralItem {
  id: string
  status: string
  rewardAmount: number
  createdAt: string
  completedAt: string | null
  referredUserId: string | null
  referredEmail: string | null
  referredPhone: string | null
}

interface ReferralData {
  code: string
  referralId: string
  stats: ReferralStats
  referrals: ReferralItem[]
}

export function ReferralsView() {
  const t = useT()
  const guard = useInFlightGuard()
  const [data, setData] = React.useState<ReferralData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [codeInput, setCodeInput] = React.useState('')
  const [codeStatus, setCodeStatus] = React.useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle')
  const [referrerName, setReferrerName] = React.useState<string | null>(null)
  const [applying, setApplying] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const visible = useVisibleCount(12, search)
  const validateSeqRef = React.useRef(0)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<ReferralData>('/referrals')
      setData(d)
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Pre-fill the referral code input if URL contains ?ref=CODE
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const ref = url.searchParams.get('ref')
    if (ref) setCodeInput(ref)
  }, [])

  const shareUrl = React.useMemo(() => {
    if (typeof window === 'undefined' || !data) return ''
    return `${window.location.origin}/?ref=${data.code}`
  }, [data?.code])

  const copyCode = async () => {
    if (!data?.code) return
    try {
      await navigator.clipboard.writeText(data.code)
      toast.success(t('ref.codeCopied'))
    } catch (e) {
      toast.error(friendlyError(e, t('pat.failedCopy')))
    }
  }

  const copyLink = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      toast.success(t('ref.linkCopied'))
    } catch (e) {
      toast.error(friendlyError(e, t('pat.failedCopy')))
    }
  }

  const shareWhatsapp = () => {
    if (!data?.code) return
    const text = t('pat2.referrals.shareText', { code: data.code, url: shareUrl })
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  const validateCode = async () => {
    const code = codeInput.trim().toUpperCase()
    if (!code) {
      setCodeStatus('idle')
      setReferrerName(null)
      return
    }
    if (data?.code && code === data.code.toUpperCase()) {
      setCodeStatus('invalid')
      setReferrerName(null)
      toast.error(tOr(t, 'pat2.referrals.ownCode', 'You cannot use your own referral code'))
      return
    }
    const seq = ++validateSeqRef.current
    setCodeStatus('validating')
    try {
      const res = await api.post<{ valid: boolean; referrerName: string | null; message?: string }>('/referrals/validate', { code })
      if (seq !== validateSeqRef.current) return
      if (res.valid) {
        setCodeStatus('valid')
        setReferrerName(res.referrerName)
      } else {
        setCodeStatus('invalid')
        setReferrerName(null)
      }
    } catch (e) {
      if (seq !== validateSeqRef.current) return
      setCodeStatus('invalid')
      toast.error(friendlyError(e, t('coupon.validateError')))
    }
  }

  const applyCode = async () => {
    const code = codeInput.trim().toUpperCase()
    if (!code) return toast.error(t('pat.enterReferralCode'))
    if (!guard.tryStart('setApplying')) return
    setApplying(true)
    try {
      await api.post('/referrals', { code })
      toast.success(t('ref.applied'))
      setCodeInput('')
      setCodeStatus('idle')
      setReferrerName(null)
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('pat.failedApply')))
    } finally {
      guard.end('setApplying'); setApplying(false)
    }
  }

  if (loading && !data) return <LoadingState label={t('common.loading')} />
  if ((error && !data) || !data) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error || t('pat.noData')}
        action={
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  const stats = [
    { label: t('ref.stats.total'), value: safeNumber(data.stats?.total), icon: Users },
    { label: t('ref.stats.registered'), value: safeNumber(data.stats?.registered), icon: CheckCircle2 },
    { label: t('ref.stats.eligible'), value: safeNumber(data.stats?.eligible), icon: TrendingUp },
    { label: t('ref.stats.rewarded'), value: safeNumber(data.stats?.rewarded), icon: Award },
  ]
  const referralList = Array.isArray(data.referrals) ? data.referrals : []
  const filteredReferrals = referralList.filter((r) => {
    const q = search.trim().toLowerCase()
    return !q || `${r.referredEmail || ''} ${r.referredPhone || ''} ${r.status || ''}`.toLowerCase().includes(q)
  })

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="space-y-3">
        <Eyebrow>{t('pat2.referrals.eyebrow')}</Eyebrow>
        <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
          {t('ref.title')}
        </h1>
        <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
          {t('ref.subtitle')}
        </p>
      </header>

      {/* Share card — deep forest panel, lime code, one primary share action */}
      <Card variant="forest" className="p-focal border-0 shadow-none">
        <CardContent className="space-y-6 px-5 sm:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <Eyebrow tone="lime">{t('ref.yourCode')}</Eyebrow>
              <p className="font-mono text-4xl font-semibold tracking-wider break-all text-sw-lime sm:text-[2.375rem]">
                {data.code}
              </p>
            </div>
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
              <Gift className="size-7" aria-hidden="true" />
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-sw-cream/80">{t('ref.yourLink')}</p>
            <p className="break-all rounded-card bg-white/10 px-4 py-3 font-mono text-sm text-sw-cream">
              {shareUrl}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <ArrowButton variant="lime" onClick={shareWhatsapp} className="w-full justify-between sm:w-auto">
              <span className="inline-flex items-center gap-2">
                <MessageCircle className="size-5" aria-hidden="true" />
                {t('ref.shareWhatsapp')}
              </span>
            </ArrowButton>
            <Button size="sm" variant="outline" onClick={copyCode} aria-label={t('ref.copyCode')}>
              <Copy className="size-5" aria-hidden="true" />
              {t('ref.copyCode')}
            </Button>
            <Button size="sm" variant="outline" onClick={copyLink}>
              <Copy className="size-5" aria-hidden="true" /> {t('ref.copyLink')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} variant="sage" className="p-card p-rise">
            <CardContent className="space-y-3 px-5 sm:px-6">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm leading-snug font-medium text-sw-muted">{s.label}</p>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest">
                  <s.icon className="size-5" aria-hidden="true" />
                </span>
              </div>
              <p className="text-[2rem] font-semibold tracking-tight text-sw-forest tabular-nums">
                {s.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Total earned — honest note kept at full reading size */}
      <StatHero
        label={t('ref.stats.earned')}
        value={<Currency amount={safeNumber(data.stats?.totalEarned)} />}
        sub={t('ref.honestNote')}
        icon={<Wallet className="size-6" aria-hidden="true" />}
      />

      {/* Apply referral code (if user has been referred by someone else) */}
      <Card className="p-card p-rise">
        <CardHeader className="px-5 sm:px-6">
          <CardTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            {t('ref.applyCode')}
          </CardTitle>
          <CardDescription className="text-base leading-relaxed text-sw-muted">
            {t('pat.referralApplySub')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-5 sm:px-6">
          <div className="flex flex-wrap gap-2">
            <Input
              value={codeInput}
              onChange={(e) => { validateSeqRef.current++; setCodeInput(e.target.value.toUpperCase()); setCodeStatus('idle'); setReferrerName(null) }}
              placeholder={t('ref.code')}
              className="min-w-44 flex-1 font-mono uppercase"
              aria-label={t('ref.code')}
              maxLength={20}
            />
            <Button size="sm" variant="outline" onClick={validateCode} disabled={codeStatus === 'validating'}>
              {codeStatus === 'validating'
                ? <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                : <Share2 className="size-5" aria-hidden="true" />}
              {t('pat2.referrals.validate')}
            </Button>
            <Button size="sm" onClick={applyCode} disabled={applying || codeStatus === 'invalid' || !codeInput.trim()}>
              {applying ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {t('common.confirm')}
            </Button>
          </div>
          {codeStatus === 'valid' && referrerName && (
            <p className="rounded-card bg-sw-sage px-4 py-3 text-base text-sw-forest">
              {t('pat2.referrals.validCode', { name: referrerName })}
            </p>
          )}
          {codeStatus === 'invalid' && (
            <p className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-base text-destructive">
              {t('pat.referralInvalid')}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Referral list */}
      <Card className="p-card p-rise">
        <CardHeader className="px-5 sm:px-6">
          <CardTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
              <Users className="size-5" aria-hidden="true" />
            </span>
            {t('ref.list.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 px-5 sm:px-6">
          {referralList.length > 0 ? (
            <ListSearch value={search} onChange={setSearch}
              placeholder={tOr(t, 'pat2.referrals.search', 'Search referrals')}
              label={tOr(t, 'pat2.referrals.search', 'Search referrals')} />
          ) : null}
          {referralList.length > 0 && filteredReferrals.length === 0 ? (
            <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
              action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
          ) : referralList.length === 0 ? (
            <EmptyArt kind="heart"
             
              title={t('ref.list.empty')}
              sub={t('pat2.referrals.emptyMsg')}
              className="border-0 px-0 py-6"
            />
          ) : (
            <ul className="max-h-96 divide-y divide-sw-hairline overflow-y-auto">
              {filteredReferrals.slice(0, visible.count).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 flex-1 basis-56 space-y-0.5">
                    <p className="truncate text-base font-semibold text-sw-forest">
                      {r.referredEmail || r.referredPhone || t('pat.referredUser')}
                    </p>
                    <p className="text-sm text-sw-muted">
                      {t('pat2.referrals.registeredOn', { date: fmtDate(r.createdAt) })}
                      {r.completedAt && ` · ${t('pat2.referrals.completedOn', { date: fmtDate(r.completedAt) })}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {r.status === 'REWARDED' && (
                      <span className="text-base font-semibold text-sw-olive tabular-nums">
                        +<Currency amount={safeNumber(r.rewardAmount)} />
                      </span>
                    )}
                    <Badge variant={r.status === 'REWARDED' ? 'lime' : 'secondary'}>
                      {statusLabel(t, 'ref.status', r.status)}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <ShowMore shown={Math.min(visible.count, filteredReferrals.length)} total={filteredReferrals.length}
            onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
            countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filteredReferrals.length)} of ${filteredReferrals.length}`, { shown: Math.min(visible.count, filteredReferrals.length), total: filteredReferrals.length })} />
        </CardContent>
      </Card>

      {/* How it works — numbered editorial steps */}
      <Card variant="sage" className="rounded-card">
        <CardHeader className="px-5 sm:px-6">
          <CardTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest">
              <Info className="size-5" aria-hidden="true" />
            </span>
            {t('ref.how.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 sm:px-6">
          <ol className="divide-y divide-sw-hairline">
            {[t('ref.how.step1'), t('ref.how.step2'), t('ref.how.step3')].map((step, i) => (
              <li key={step} className="flex items-start gap-4 py-4">
                <span className="shrink-0 text-sm font-bold tracking-[0.16em] text-sw-forest">
                  ✦ 0{i + 1}
                </span>
                <span className="text-base leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}
