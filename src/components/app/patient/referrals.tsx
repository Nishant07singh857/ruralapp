'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Gift, Copy, Share2, MessageCircle, Users, CheckCircle2, Award, Wallet,
  TrendingUp, Loader2, Sparkles, Info,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
  const [data, setData] = React.useState<ReferralData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [codeInput, setCodeInput] = React.useState('')
  const [codeStatus, setCodeStatus] = React.useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle')
  const [referrerName, setReferrerName] = React.useState<string | null>(null)
  const [applying, setApplying] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<ReferralData>('/referrals')
      setData(d)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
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
    } catch (e: any) {
      toast.error(e?.message || 'Failed to copy')
    }
  }

  const copyLink = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      toast.success(t('ref.linkCopied'))
    } catch (e: any) {
      toast.error(e?.message || 'Failed to copy')
    }
  }

  const shareWhatsapp = () => {
    if (!data?.code) return
    const text = `I'm using Swasth to find medicines from verified pharmacies near me. Use my referral code ${data.code} to sign up and get ₹25 off your first order! ${shareUrl}`
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  const validateCode = async () => {
    const code = codeInput.trim().toUpperCase()
    if (!code) {
      setCodeStatus('idle')
      setReferrerName(null)
      return
    }
    setCodeStatus('validating')
    try {
      const res = await api.post<{ valid: boolean; referrerName: string | null; message?: string }>('/referrals/validate', { code })
      if (res.valid) {
        setCodeStatus('valid')
        setReferrerName(res.referrerName)
      } else {
        setCodeStatus('invalid')
        setReferrerName(null)
      }
    } catch (e: any) {
      setCodeStatus('invalid')
      toast.error(e?.message || t('coupon.validateError'))
    }
  }

  const applyCode = async () => {
    const code = codeInput.trim().toUpperCase()
    if (!code) return toast.error('Enter a referral code')
    setApplying(true)
    try {
      await api.post('/referrals', { code })
      toast.success(t('ref.applied'))
      setCodeInput('')
      setCodeStatus('idle')
      setReferrerName(null)
      load()
    } catch (e: any) {
      toast.error(e?.message || 'Failed to apply')
    } finally {
      setApplying(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !data) return <ErrorState message={error || 'No data'} onRetry={load} />

  const stats = [
    { label: t('ref.stats.total'), value: data.stats.total, icon: Users, color: 'text-emerald-700 bg-emerald-50' },
    { label: t('ref.stats.registered'), value: data.stats.registered, icon: CheckCircle2, color: 'text-teal-700 bg-teal-50' },
    { label: t('ref.stats.eligible'), value: data.stats.eligible, icon: TrendingUp, color: 'text-amber-700 bg-amber-50' },
    { label: t('ref.stats.rewarded'), value: data.stats.rewarded, icon: Award, color: 'text-emerald-700 bg-emerald-50' },
  ]

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <Gift className="h-5 w-5 text-primary" />
          {t('ref.title')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">{t('ref.subtitle')}</p>
      </div>

      {/* Referral code hero card */}
      <Card className="bg-gradient-to-br from-emerald-50 via-teal-50 to-amber-50 border-emerald-200/60">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Gift className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="text-xs uppercase tracking-wide text-emerald-800/80">{t('ref.yourCode')}</div>
              <div className="flex items-center gap-3 mt-1 flex-wrap">
                <div className="font-mono text-2xl font-bold tracking-wider text-emerald-900">
                  {data.code}
                </div>
                <Button size="sm" variant="outline" onClick={copyCode} aria-label={t('ref.copyCode')}>
                  <Copy className="h-3.5 w-3.5" />
                  {t('ref.copyCode')}
                </Button>
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs text-muted-foreground mb-1">{t('ref.yourLink')}</div>
            <div className="flex items-stretch gap-2 flex-wrap">
              <Input
                readOnly
                value={shareUrl}
                className="flex-1 min-w-0 font-mono text-xs"
                aria-label={t('ref.yourLink')}
              />
              <Button size="sm" variant="outline" onClick={copyLink}>
                <Copy className="h-3.5 w-3.5" /> {t('ref.copyLink')}
              </Button>
              <Button size="sm" variant="outline" onClick={shareWhatsapp} className="text-emerald-700 border-emerald-300 hover:bg-emerald-50">
                <MessageCircle className="h-3.5 w-3.5" /> {t('ref.shareWhatsapp')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stats grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <Card key={i}>
            <CardContent className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground line-clamp-1">{s.label}</span>
                <span className={`h-7 w-7 rounded-md flex items-center justify-center ${s.color}`}>
                  <s.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="text-xl font-semibold tabular-nums">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Total earned highlight */}
      <Card className="border-emerald-200/60 bg-emerald-50/40">
        <CardContent className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
              <Wallet className="h-3.5 w-3.5" /> {t('ref.stats.earned')}
            </div>
            <div className="text-2xl font-semibold text-emerald-800 tabular-nums mt-0.5">
              <Currency amount={data.stats.totalEarned} />
            </div>
          </div>
          <div className="text-right text-xs text-muted-foreground max-w-xs">
            Earn ₹50 wallet credit every time a friend places their first order using your code.
          </div>
        </CardContent>
      </Card>

      {/* Apply referral code (if user has been referred by someone else) */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            {t('ref.applyCode')}
          </CardTitle>
          <CardDescription className="text-xs">
            Got a friend's referral code? Apply it here to earn ₹25 off your first order.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex gap-2 flex-wrap">
            <Input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder={t('ref.code')}
              className="flex-1 min-w-[160px] uppercase font-mono"
              aria-label={t('ref.code')}
              maxLength={20}
            />
            <Button size="sm" variant="outline" onClick={validateCode} disabled={codeStatus === 'validating'}>
              {codeStatus === 'validating' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
              Validate
            </Button>
            <Button size="sm" onClick={applyCode} disabled={applying || codeStatus === 'invalid' || !codeInput.trim()}>
              {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {t('common.confirm')}
            </Button>
          </div>
          {codeStatus === 'valid' && referrerName && (
            <div className="rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-2 text-xs">
              Valid code — referred by <strong>{referrerName}</strong>. Tap confirm to apply.
            </div>
          )}
          {codeStatus === 'invalid' && (
            <div className="rounded-md bg-rose-50 text-rose-800 border border-rose-200 px-3 py-2 text-xs">
              Invalid referral code. Please double-check with your friend.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Referral list */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            {t('ref.list.title')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.referrals.length === 0 ? (
            <EmptyState
              icon={Gift}
              title={t('ref.list.empty')}
              message="Share your code via WhatsApp or copy it to start earning rewards."
            />
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {data.referrals.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate">
                      {r.referredEmail || r.referredPhone || 'Referred user'}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Registered {new Date(r.createdAt).toLocaleDateString()}
                      {r.completedAt && ` · Completed ${new Date(r.completedAt).toLocaleDateString()}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.status === 'REWARDED' && (
                      <span className="text-xs text-emerald-700 font-medium">+<Currency amount={r.rewardAmount} /></span>
                    )}
                    <Badge variant="outline" className={`text-[11px] ${referralStatusClass(r.status)}`}>
                      {t(`ref.status.${r.status}`)}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* How it works */}
      <Card className="border-dashed">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Info className="h-4 w-4 text-primary" />
            {t('ref.how.title')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2 text-sm">
            <li className="flex items-start gap-2">
              <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-full bg-primary/10 text-primary text-xs font-semibold">1</span>
              <span>{t('ref.how.step1')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-full bg-primary/10 text-primary text-xs font-semibold">2</span>
              <span>{t('ref.how.step2')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-full bg-primary/10 text-primary text-xs font-semibold">3</span>
              <span>{t('ref.how.step3')}</span>
            </li>
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}

function referralStatusClass(status: string): string {
  switch (status) {
    case 'REGISTERED': return 'bg-amber-100 text-amber-800 border-amber-200'
    case 'ELIGIBLE': return 'bg-teal-100 text-teal-800 border-teal-200'
    case 'REWARDED': return 'bg-emerald-100 text-emerald-800 border-emerald-200'
    case 'EXPIRED': return 'bg-zinc-100 text-zinc-700 border-zinc-200'
    default: return 'bg-muted text-muted-foreground border-border'
  }
}
