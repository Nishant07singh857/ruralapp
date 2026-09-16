'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Plus, Loader2, Users, UserPlus, Calendar } from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface FamilyMember {
  id: string
  name: string
  relationship: string
  dob: string | null
  gender: string | null
}

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
}

const REL_COLORS: Record<string, string> = {
  Self: 'bg-emerald-100 text-emerald-800',
  Father: 'bg-amber-100 text-amber-800',
  Mother: 'bg-rose-100 text-rose-800',
  Spouse: 'bg-teal-100 text-teal-800',
  Child: 'bg-violet-100 text-violet-800',
  Other: 'bg-zinc-100 text-zinc-700',
}

export function FamilyView() {
  const t = useT()
  const [members, setMembers] = React.useState<FamilyMember[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)

  const [name, setName] = React.useState('')
  const [relationship, setRelationship] = React.useState('Self')
  const [dob, setDob] = React.useState('')
  const [gender, setGender] = React.useState<'male' | 'female' | 'other'>('male')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: FamilyMember[] }>('/family-members')
      setMembers(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const resetForm = () => {
    setName('')
    setRelationship('Self')
    setDob('')
    setGender('male')
  }

  const handleAdd = async () => {
    if (!name.trim()) {
      toast.error('Name is required')
      return
    }
    setSubmitting(true)
    try {
      await api.post('/family-members', {
        name: name.trim(),
        relationship,
        dob: dob || undefined,
        gender,
      })
      toast.success('Family member added')
      setOpen(false)
      resetForm()
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {t('nav.family')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track health records and order medicines for your loved ones.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Add family member
        </Button>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No family members yet"
          message="Add a member to track their health records separately."
          actionLabel="Add family member"
          onAction={() => setOpen(true)}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((m) => (
            <Card key={m.id}>
              <CardContent className="p-4 flex items-start gap-3">
                <Avatar className="h-12 w-12">
                  <AvatarFallback className="bg-primary text-primary-foreground">
                    {initials(m.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{m.name}</div>
                  <div className="flex items-center gap-2 flex-wrap mt-1">
                    <Badge
                      variant="outline"
                      className={`text-[11px] ${REL_COLORS[m.relationship] || REL_COLORS.Other}`}
                    >
                      {m.relationship}
                    </Badge>
                    {m.gender && (
                      <span className="text-[11px] text-muted-foreground capitalize">{m.gender}</span>
                    )}
                  </div>
                  {m.dob && (
                    <div className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                      <Calendar className="h-3 w-3" />
                      Born {new Date(m.dob).toLocaleDateString()}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              Add family member
            </DialogTitle>
            <DialogDescription>
              Add a loved one to manage their prescriptions and orders.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="fm-name">Full name *</Label>
              <Input
                id="fm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="fm-rel">Relationship</Label>
                <Select value={relationship} onValueChange={setRelationship}>
                  <SelectTrigger id="fm-rel" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['Self', 'Father', 'Mother', 'Spouse', 'Child', 'Other'].map((r) => (
                      <SelectItem key={r} value={r}>{r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fm-gender">Gender</Label>
                <Select value={gender} onValueChange={(v) => setGender(v as any)}>
                  <SelectTrigger id="fm-gender" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fm-dob">Date of birth</Label>
              <Input
                id="fm-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleAdd} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
