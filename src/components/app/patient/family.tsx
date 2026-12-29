'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose, useConfirm } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Plus, Loader2, UserPlus, Calendar } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyArt, fmtDate, useInFlightGuard, ListSearch, tOr } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface FamilyMember {
  id: string
  name: string
  relationship: string
  dob: string | null
  gender: string | null
}

function initials(name?: string | null) {
  return (name || '?').split(/\s+/).map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?'
}

const RELATIONSHIPS = ['Self', 'Father', 'Mother', 'Spouse', 'Child', 'Other']
const GENDERS = ['male', 'female', 'other']

export function FamilyView() {
  const t = useT()
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const [search, setSearch] = React.useState('')
  const [removingId, setRemovingId] = React.useState<string | null>(null)
  const [members, setMembers] = React.useState<FamilyMember[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)

  const [name, setName] = React.useState('')
  const [relationship, setRelationship] = React.useState('Self')
  const [dob, setDob] = React.useState('')
  const [gender, setGender] = React.useState<'male' | 'female' | 'other' | ''>('')
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [formError, setFormError] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: FamilyMember[] }>('/family-members')
      setMembers(data.items || [])
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const resetForm = () => {
    setName('')
    setRelationship('Self')
    setDob('')
    setGender('')
    setEditingId(null)
    setFormError('')
  }
  const openEdit = (m: FamilyMember) => {
    setEditingId(m.id)
    setName(m.name)
    setRelationship(m.relationship)
    setDob(m.dob ? m.dob.slice(0, 10) : '')
    setGender((m.gender as typeof gender) || '')
    setFormError('')
    setOpen(true)
  }
  const removeMember = async (m: FamilyMember) => {
    if (!await confirm(t('pat.removeMemberConfirm', { name: m.name }), { destructive: true })) return
    if (!guard.tryStart(`remove-${m.id}`)) return
    setRemovingId(m.id)
    try {
      await api.del(`/family-members/${m.id}`)
      toast.success(t('pat.familyRemoved'))
      load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end(`remove-${m.id}`); setRemovingId(null)
    }
  }
  const visibleMembers = members.filter((m) => {
    const q = search.trim().toLowerCase()
    return !q || `${m.name || ''} ${m.relationship || ''}`.toLowerCase().includes(q)
  })

  const handleAdd = async () => {
    if (!name.trim()) { setFormError(t('pat.nameRequired')); return }
    if (dob && dob > new Date().toISOString().slice(0, 10)) {
      setFormError(t('pat.dobFuture')); return
    }
    if (relationship === 'Self' && members.some((m) => m.relationship === 'Self' && m.id !== editingId)) {
      setFormError(t('pat.duplicateSelf')); return
    }
    setFormError('')
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        relationship,
        dob: dob || undefined,
        gender: gender || undefined,
      }
      if (editingId) {
        await api.patch(`/family-members/${editingId}`, payload)
        toast.success(t('pat.familyUpdated'))
      } else {
        await api.post('/family-members', payload)
        toast.success(t('pat.familyAdded'))
      }
      setOpen(false)
      resetForm()
      load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <Eyebrow>{t('pat2.family.eyebrow')}</Eyebrow>
          <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
            {t('nav.family')}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
            {t('pat.familySub')}
          </p>
        </div>
        <ArrowButton onClick={() => setOpen(true)} className="w-full justify-between sm:w-auto">
          {t('pat.addFamilyMember')}
        </ArrowButton>
      </header>

      {confirmDialog}
      {members.length > 3 ? (
        <ListSearch value={search} onChange={setSearch}
          placeholder={tOr(t, 'pat2.family.search', 'Search family members')}
          label={tOr(t, 'pat2.family.search', 'Search family members')} />
      ) : null}
      {loading && members.length === 0 ? (
        <LoadingState label={t('common.loading')} />
      ) : error ? (
        <ErrorState
          title={t('common.error')}
          description={error}
          action={
            <Button variant="outline" size="sm" onClick={load}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : visibleMembers.length === 0 && members.length > 0 ? (
        <EmptyArt kind="search"
          title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>}
        />
      ) : members.length === 0 ? (
        <EmptyArt kind="heart"
         
          title={t('pat.noFamily')}
          sub={t('pat.noFamilyMsg')}
          action={
            <ArrowButton onClick={() => setOpen(true)}>
              {t('pat.addFamilyMember')}
            </ArrowButton>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleMembers.map((m) => (
            <Card key={m.id} className="p-card p-rise">
              <CardContent className="space-y-4 px-5 sm:px-6">
                <div className="flex items-center gap-4">
                  <Avatar className="size-14 shrink-0">
                    <AvatarFallback className="bg-sw-lime text-lg font-semibold text-sw-forest">
                      {initials(m.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="break-words text-lg font-semibold text-sw-forest">{m.name}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        {RELATIONSHIPS.includes(m.relationship)
                          ? t(`pat.rel.${m.relationship.toLowerCase()}`)
                          : m.relationship}
                      </Badge>
                      {m.gender && (
                        <span className="text-sm text-sw-muted">
                          {GENDERS.includes(m.gender) ? t(`pat.${m.gender}`) : m.gender}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-sw-hairline pt-3">
                  <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={() => openEdit(m)}>
                    {t('pat.editMember')}
                  </Button>
                  <Button
                    variant="ghost" size="sm"
                    className="min-h-12 rounded-full px-4 text-destructive hover:bg-destructive/10"
                    disabled={removingId === m.id}
                    onClick={() => removeMember(m)}
                  >
                    {removingId === m.id ? t('common.loading') : t('common.delete')}
                  </Button>
                </div>
                {m.dob && (
                  <p className="flex items-center gap-2 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <Calendar className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                    {t('pat2.family.born', { date: fmtDate(m.dob) })}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add dialog */}
      <Dialog open={open} onOpenChange={(o) => { if (!submitting) setOpen(o) }}>
        <DialogContent showCloseButton={false} className="rounded-card sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest pe-12">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                <UserPlus className="size-5" aria-hidden="true" />
              </span>
              {editingId ? t('pat.editMember') : t('pat.addFamilyMember')}
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pat.familyAddSub')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="fm-name">{t('pat.fullName')} *</Label>
              <Input
                id="fm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('pat2.family.namePlaceholder')}
                autoFocus
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="fm-rel">{t('pat.relationship')}</Label>
                <Select value={relationship} onValueChange={setRelationship}>
                  <SelectTrigger id="fm-rel" className="w-full rounded-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIPS.map((r) => (
                      <SelectItem key={r} value={r}>{t(`pat.rel.${r.toLowerCase()}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fm-gender">{t('pat.gender')}</Label>
                <Select value={gender} onValueChange={(v) => setGender(v as any)}>
                  <SelectTrigger id="fm-gender" className="w-full rounded-full">
                    <SelectValue placeholder={t('pat.selectGender')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">{t('pat.male')}</SelectItem>
                    <SelectItem value="female">{t('pat.female')}</SelectItem>
                    <SelectItem value="other">{t('pat.other')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fm-dob">{t('pat.dateOfBirth')}</Label>
              <Input
                id="fm-dob"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={dob}
                onChange={(e) => setDob(e.target.value)}
              />
            </div>
          </div>

          {formError && <p role="alert" className="text-base font-semibold text-destructive">{formError}</p>}
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <ArrowButton onClick={handleAdd} disabled={submitting} className="justify-between sm:justify-center">
              <span className="inline-flex items-center gap-2">
                {submitting
                  ? <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                  : <Plus className="size-5" aria-hidden="true" />}
                {editingId ? t('common.save') : t('pat2.family.addMember')}
              </span>
            </ArrowButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
