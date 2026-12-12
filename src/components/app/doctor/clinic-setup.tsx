import * as React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Store, Loader2, Save, CheckCircle2, User, FlaskConical } from 'lucide-react'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { LoadingState } from '@/components/app/common/states'
import { LicencePanel } from '@/components/app/common/licence-panel'

export function DocClinicSetup() {
  const [clinics, setClinics] = React.useState<any[]>([])
  const [labs, setLabs] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [savingLab, setSavingLab] = React.useState(false)

  // Form State - Pharmacy
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')

  // Form State - Lab
  const [labName, setLabName] = React.useState('')

  React.useEffect(() => {
    Promise.all([
      api.get<{ clinics: any[] }>('/doctor/clinic'),
      api.get<{ items: any[] }>('/doctor/labs')
    ])
      .then(([clinicRes, labRes]) => {
        setClinics(clinicRes.clinics || [])
        setLabs(labRes.items || [])
      })
      .catch((err) => toast.error('Failed to load clinic details'))
      .finally(() => setLoading(false))
  }, [])

  const handleCreatePharmacy = async () => {
    if (!name || !email || !password) {
      toast.error('All fields are required')
      return
    }
    try {
      setSaving(true)
      const res = await api.post<{ clinics: any[] }>('/doctor/clinic', { name, email, password })
      toast.success('Clinic pharmacy created successfully!')
      setClinics(res.clinics || [])
      setName('')
      setEmail('')
      setPassword('')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  const handleCreateLab = async () => {
    if (!labName) {
      toast.error('Lab name is required')
      return
    }
    try {
      setSavingLab(true)
      const res = await api.post<{ lab: any }>('/doctor/labs', { name: labName })
      toast.success('Lab created successfully!')
      setLabs([...labs, res.lab])
      setLabName('')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSavingLab(false)
    }
  }

  if (loading) return <LoadingState message="Loading clinic details..." />

  return (
    <div className="max-w-2xl mx-auto space-y-8 pb-8">
      <LicencePanel entityType="doctor" />
      <div>
        <div className="flex items-center gap-2 mb-6">
          <Store className="h-6 w-6 text-primary" />
          <h1 className="text-xl md:text-2xl font-semibold">My Clinic Setup</h1>
        </div>

        {clinics.length > 0 && (
          <div className="space-y-4 mb-6">
            <h2 className="text-lg font-medium text-gray-800">Existing Pharmacies</h2>
            {clinics.map(clinic => (
              <Card key={clinic.id} className="border-emerald-200 bg-emerald-50/20">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    {clinic.name}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="bg-white rounded-md p-4 border border-emerald-100 flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-gray-800">
                      <User className="h-4 w-4 text-gray-400" />
                      <span>Email: <strong>{clinic.user?.email || 'N/A'}</strong></span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{clinics.length > 0 ? 'Add Another Pharmacy' : 'Create Clinic Pharmacy'}</CardTitle>
            <CardDescription>Create a dedicated pharmacy account for your clinic.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="clinicName">Clinic Pharmacy Name</Label>
              <Input id="clinicName" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Apollo Clinic Pharmacy" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pharmaEmail">Pharmacist Login Email</Label>
              <Input id="pharmaEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pharmacist@myclinic.com" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pharmaPassword">Pharmacist Login Password</Label>
              <Input id="pharmaPassword" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create a strong password" />
            </div>
          </CardContent>
          <CardFooter>
            <Button onClick={handleCreatePharmacy} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Save className="mr-2 h-4 w-4" /> Create Pharmacy
            </Button>
          </CardFooter>
        </Card>
      </div>

      <div className="pt-6 border-t">
        <div className="flex items-center gap-2 mb-6">
          <FlaskConical className="h-6 w-6 text-blue-600" />
          <h2 className="text-xl md:text-2xl font-semibold">My Labs</h2>
        </div>

        {labs.length > 0 && (
          <div className="space-y-4 mb-6">
            {labs.map(lab => (
              <Card key={lab.id} className="border-blue-200 bg-blue-50/20">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg flex items-center gap-2 text-blue-800">
                    <CheckCircle2 className="h-5 w-5 text-blue-600" />
                    {lab.name}
                  </CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Create Associated Lab</CardTitle>
            <CardDescription>Create an in-house laboratory to receive blood test requests.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="labName">Lab Name</Label>
              <Input id="labName" value={labName} onChange={(e) => setLabName(e.target.value)} placeholder="e.g. Apollo Diagnostics" />
            </div>
          </CardContent>
          <CardFooter>
            <Button onClick={handleCreateLab} disabled={savingLab} className="w-full sm:w-auto">
              {savingLab && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Save className="mr-2 h-4 w-4" /> Create Lab
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
