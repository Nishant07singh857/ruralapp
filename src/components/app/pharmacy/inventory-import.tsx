'use client'

import * as React from 'react'
import { formatINR, toPaise } from '@/lib/money'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  UploadCloud, Download, FileSpreadsheet, Loader2, CheckCircle2,
  AlertTriangle, Package, RefreshCw, Pill,
} from 'lucide-react'
import { ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'
import {
  EmptyArt, PanelHead, ProgressRing, SectionCard, StatHero, Timeline, rise,
} from './ui'
import { ArrowButton } from '@/components/design/arrow-button'
import { friendlyError } from '@/lib/friendly-error'
import { useInFlightGuard } from './pharmacy-utils'
import { BackButton } from '@/components/design/back-button'

interface CsvRow {
  medicineName: string
  batchNumber: string
  expiryDate: string
  quantity: number
  mrp: number
  sellingPrice: number
  rowNumber: number
  errors: string[]
}

interface ImportResult {
  imported: number
  skipped: number
  errors: Array<{ row: number; message: string; data?: Partial<CsvRow> }>
  newMedicines: Array<{ id: string; name: string }>
}

const REQUIRED_COLS = ['medicineName', 'batchNumber', 'expiryDate', 'quantity', 'mrp', 'sellingPrice']
const REQUIRED_COLS_LOWER = REQUIRED_COLS.map((c) => c.toLowerCase())
function sampleExpiry(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
}
const TEMPLATE_SAMPLE: Omit<CsvRow, 'rowNumber' | 'errors'>[] = [
  { medicineName: 'Crocin 500mg', batchNumber: 'CRO2501A', expiryDate: sampleExpiry(365), quantity: 50, mrp: 30, sellingPrice: 28 },
  { medicineName: 'Azithral 500', batchNumber: 'AZI2502B', expiryDate: sampleExpiry(270), quantity: 20, mrp: 120, sellingPrice: 115 },
  { medicineName: 'Glycomet 500', batchNumber: 'GLY2503C', expiryDate: sampleExpiry(180), quantity: 30, mrp: 65, sellingPrice: 62 },
]

// RFC-4180-ish CSV parser: handles quoted fields, escaped quotes, CRLF/LF.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else { inQuotes = false }
      } else { field += c }
    } else {
      if (c === '"') inQuotes = true
      else if (c === ',') { row.push(field); field = '' }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++
        row.push(field); field = ''
        if (row.some((x) => x.trim().length > 0)) rows.push(row)
        row = []
      } else field += c
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((x) => x.trim().length > 0)) rows.push(row)
  }
  return rows
}

function rowsToCsv(rows: Omit<CsvRow, 'rowNumber' | 'errors'>[]): string {
  const escape = (s: string) => `"${s.replace(/"/g, '""')}"`
  const header = REQUIRED_COLS.join(',')
  const body = rows
    .map((r) => [escape(r.medicineName), escape(r.batchNumber), escape(r.expiryDate), String(r.quantity), String(r.mrp), String(r.sellingPrice)].join(','))
    .join('\n')
  return `${header}\n${body}\n`
}

function validateRow(raw: Record<string, string>, rowNumber: number): CsvRow {
  const errors: string[] = []
  const medicineName = (raw.medicineName || '').toString().trim()
  const batchNumber = (raw.batchNumber || '').toString().trim()
  const expiryDate = (raw.expiryDate || '').toString().trim()
  const qtyRaw = (raw.quantity || '').toString().trim()
  const mrpRaw = (raw.mrp || '').toString().trim()
  const sellRaw = (raw.sellingPrice || '').toString().trim()

  // Errors are i18n KEYS, translated at render (Hindi mode included).
  if (!medicineName) errors.push('fix3.importErrName')
  if (!expiryDate) errors.push('fix3.importErrExpiryMissing')
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push('fix3.importErrExpiryFormat')
  else {
    const d = new Date(expiryDate + 'T00:00:00Z')
    if (Number.isNaN(d.getTime())) errors.push('fix3.importErrExpiryInvalid')
    else if (d.getTime() <= Date.now()) errors.push('fix3.importErrExpiryPast')
  }

  const quantity = /^\d+$/.test(qtyRaw) ? parseInt(qtyRaw, 10) : NaN
  if (Number.isNaN(quantity) || quantity < 0) errors.push('fix3.importErrQty')
  const mrp = parseFloat(mrpRaw)
  if (Number.isNaN(mrp) || mrp <= 0) errors.push('fix3.importErrMrp')
  const sellingPrice = parseFloat(sellRaw)
  if (Number.isNaN(sellingPrice) || sellingPrice <= 0) errors.push('fix3.importErrSell')
  if (!Number.isNaN(sellingPrice) && !Number.isNaN(mrp) && sellingPrice > mrp) errors.push('fix3.importErrSellAboveMrp')

  return {
    medicineName, batchNumber, expiryDate,
    quantity: Number.isNaN(quantity) ? 0 : quantity,
    mrp: Number.isNaN(mrp) ? 0 : mrp,
    sellingPrice: Number.isNaN(sellingPrice) ? 0 : sellingPrice,
    rowNumber, errors,
  }
}

function parseAndValidate(text: string): { rows: CsvRow[]; missing: string[]; headerOk: boolean } {
  const rows = parseCsv(text)
  if (rows.length < 2) return { rows: [], missing: [], headerOk: false }
  const headerCells = rows[0].map((h) => h.trim().toLowerCase())
  const headerIdx: Record<string, number> = {}
  const missing: string[] = []
  for (let i = 0; i < headerCells.length; i++) {
    const idx = REQUIRED_COLS_LOWER.indexOf(headerCells[i])
    if (idx >= 0) headerIdx[REQUIRED_COLS[idx]] = i
  }
  for (const c of REQUIRED_COLS) {
    if (headerIdx[c] === undefined) missing.push(c)
  }
  if (missing.length > 0) return { rows: [], missing, headerOk: false }
  const out: CsvRow[] = []
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]
    const raw: Record<string, string> = {}
    for (const c of REQUIRED_COLS) {
      const idx = headerIdx[c]
      raw[c] = (cells[idx] || '').toString().trim()
    }
    out.push(validateRow(raw, i + 1))
  }
  return { rows: out, missing, headerOk: true }
}

export function PhInventoryImportView() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const [csvText, setCsvText] = React.useState('')
  const [fileName, setFileName] = React.useState<string | null>(null)
  const [rows, setRows] = React.useState<CsvRow[]>([])
  const [missing, setMissing] = React.useState<string[]>([])
  const [headerOk, setHeaderOk] = React.useState(true)
  const [dragOver, setDragOver] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const guard = useInFlightGuard()
  const [result, setResult] = React.useState<ImportResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [showAllRows, setShowAllRows] = React.useState(false)

  const ingest = (text: string, name?: string) => {
    setError(null)
    setResult(null)
    setCsvText(text)
    if (name) setFileName(name)
    if (!text.trim()) {
      setRows([])
      setMissing([])
      setHeaderOk(true)
      return
    }
    const parsed = parseAndValidate(text)
    setRows(parsed.rows)
    setMissing(parsed.missing)
    setHeaderOk(parsed.headerOk)
  }

  const handleFile = async (f: File) => {
    if (!f.name.toLowerCase().endsWith('.csv') && f.type !== 'text/csv') {
      toast.error(t('pro3.pharm.uploadCsvOnly'))
      return
    }
    if (f.size > 5 * 1024 * 1024) {
      toast.error(t('pro3.pharm.fileTooLarge'))
      return
    }
    const text = await f.text()
    ingest(text, f.name)
  }

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) handleFile(f)
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) handleFile(f)
  }

  const downloadTemplate = () => {
    const csv = rowsToCsv(TEMPLATE_SAMPLE)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'swasth-inventory-template.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const importRows = async () => {
    if (!pharmacyId) {
      toast.error(t('pro3.pharm.noPharmacy'))
      return
    }
    const validRows = rows.filter((r) => r.errors.length === 0)
    if (validRows.length === 0) {
      toast.error(t('pro3.pharm.noValidRows'))
      return
    }
    if (!guard.acquire('import')) return
    setSubmitting(true)
    setError(null)
    try {
      const form = new FormData()
      // We pass the raw CSV text so the server re-validates and is the source of truth
      const blob = new Blob([csvText], { type: 'text/csv' })
      form.append('file', blob, fileName || 'inventory.csv')
      const res = await fetch(`/api/v1/pharmacies/${pharmacyId}/inventory/import`, {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      })
      const text = await res.text()
      let json: any
      try { json = JSON.parse(text) } catch { throw new Error(t('pro3.pharm.importInvalidResponse')) }
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || t('pro3.pharm.importFailed'))
      }
      const data = json.data as ImportResult
      setResult(data)
      if (data.imported > 0) {
        toast.success(t('csvImport.success', { n: data.imported }))
        // Trigger refresh of inventory list (the inventory view listens for this event)
        window.dispatchEvent(new CustomEvent('swasth:inventory-update', { detail: { importBatch: true } }))
      } else {
        toast.error(t('csvImport.noImports'))
      }
    } catch (e: any) {
      setError(friendlyError(e, t('pro3.pharm.importFailed')))
      toast.error(friendlyError(e, t('pro3.pharm.importFailed')))
    } finally {
      setSubmitting(false); guard.release('import')
    }
  }

  const reset = () => {
    setCsvText('')
    setRows([])
    setMissing([])
    setHeaderOk(true)
    setFileName(null)
    setResult(null)
    setError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const validCount = rows.filter((r) => r.errors.length === 0).length
  const invalidCount = rows.length - validCount

  if (!pharmacyId) {
    return <ErrorState title={t('pro3.pharm.noPharmacyLinked')} message={t('pro3.pharm.contactAdminImport')} />
  }

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.importEyebrow')}
        title={t('csvImport.title')}
        accent={t('pro3.pharm.importAccent')}
        sub={t('csvImport.subtitle')}
        actions={
          <>
            <BackButton onClick={() => setView('ph-inventory')}>{t('common.back')}</BackButton>
            <Button variant="outline" size="sm" onClick={downloadTemplate}>
              <Download className="h-4 w-4 me-1.5" aria-hidden /> {t('csvImport.template')}
            </Button>
          </>
        }
      />

      <Timeline
        steps={[
          { label: t('csvImport.template'), state: rows.length > 0 || result ? 'done' : 'current' },
          { label: t('csvImport.dropzone'), state: result ? 'done' : rows.length > 0 ? 'done' : 'upcoming' },
          { label: t('csvImport.preview'), state: result ? 'done' : rows.length > 0 ? 'current' : 'upcoming' },
          { label: t('csvImport.resultTitle'), state: result ? 'current' : 'upcoming' },
        ]}
      />

      {/* Compliance banner */}
      <div className="ph-rowcard flex items-start gap-2 rounded-[20px] border border-sw-lime bg-sw-mint p-5 text-sw-forest">
        <AlertTriangle className="h-5 w-5 text-sw-forest shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="text-lg font-semibold">{t('csvImport.complianceTitle')}</div>
          <p className="ph-desc">{t('csvImport.complianceBody')}</p>
        </div>
      </div>

      {/* Dropzone */}
      {!result && (
        <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
          <CardContent className="p-5 sm:p-6">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click() } }}
              className={`ph-dropzone pressable cursor-pointer rounded-[20px] border-2 border-dashed p-6 text-center transition-[color,background-color,border-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-10 ${dragOver ? 'border-sw-forest bg-sw-mint' : 'border-sw-hairline bg-sw-sage hover:border-sw-olive/60 hover:bg-sw-mint'}`}
              aria-label={t('csvImport.dropzone')}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={onInputChange}
                className="hidden"
              />
              <span className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full bg-sw-lime">
                <FileSpreadsheet className="h-8 w-8 text-sw-forest" aria-hidden />
              </span>
              <div className="text-lg font-semibold text-sw-forest">
                {fileName ? fileName : t('csvImport.dropzone')}
              </div>
              <div className="ph-desc mt-1">
                {t('csvImport.dropzoneHint')}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Header errors */}
      {!headerOk && missing.length > 0 && (
        <ErrorState
          title={t('csvImport.missingColsTitle')}
          message={`${t('csvImport.missingCols')}: ${missing.join(', ')}`}
          onRetry={reset}
        />
      )}

      {/* Preview */}
      {!result && rows.length > 0 && (
        <>
          <SectionCard title={t('csvImport.preview')} eyebrow={t('csvImport.title')}>
            <div className="flex flex-wrap items-center gap-4">
              <ProgressRing
                value={rows.length > 0 ? Math.round((validCount / rows.length) * 100) : 0}
                size={72}
                label={`${rows.length > 0 ? Math.round((validCount / rows.length) * 100) : 0}%`}
                sub={t('csvImport.validRows')}
              />
              <dl className="grid min-w-[220px] flex-1 grid-cols-2 gap-3 text-base sm:grid-cols-4">
                <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.totalRows')}</dt><dd className="text-[28px] font-bold tabular-nums text-sw-forest">{rows.length}</dd></div>
                <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.validRows')}</dt><dd className="text-[28px] font-bold tabular-nums text-sw-forest">{validCount}</dd></div>
                <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.invalidRows')}</dt><dd className={`text-[28px] font-bold tabular-nums ${invalidCount > 0 ? 'text-destructive' : 'text-sw-forest'}`}>{invalidCount}</dd></div>
                <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.preview')}</dt><dd className="text-[28px] font-bold tabular-nums text-sw-forest">{showAllRows ? rows.length : Math.min(rows.length, 10)}/{rows.length}</dd></div>
              </dl>
            </div>
            <div role="img" aria-label={`${t('csvImport.validRows')} ${validCount}/${rows.length}`} className="ph-thinbar mt-3 overflow-hidden rounded-full bg-sw-mint">
              <div className="h-full rounded-full bg-sw-forest transition-[width] duration-250 ease-out motion-reduce:transition-none" style={{ width: `${rows.length > 0 ? Math.round((validCount / rows.length) * 100) : 0}%` }} />
            </div>
          </SectionCard>

          <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
            <CardHeader className="pb-2">
              <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
                <Pill className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('csvImport.previewTitle')}
              </CardTitle>
              <CardDescription className="text-base">{t('csvImport.previewDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                {(showAllRows ? rows : rows.slice(0, 10)).map((r, idx) => (
                  <li key={r.rowNumber} style={rise(idx).style} className={`ph-rowcard motion-safe:animate-slide-up-fade rounded-[20px] border p-4 ${r.errors.length > 0 ? 'border-destructive/40 bg-destructive/5' : 'border-sw-hairline bg-sw-card'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">#{r.rowNumber}</span>
                        <div className="truncate text-lg font-semibold text-sw-forest">{r.medicineName || '—'}</div>
                        <div className="text-base font-bold">
                          {t('pro3.pharm.batchLabel', { batch: r.batchNumber || '—' })} · {t('pro3.pharm.expiryLabel', { date: r.expiryDate || '—' })}
                        </div>
                      </div>
                      {r.errors.length === 0 ? (
                        <Badge variant="outline" className="rounded-full border-transparent bg-sw-forest px-3 py-1 text-sm font-semibold text-sw-cream">
                          <CheckCircle2 className="me-1 h-4 w-4" aria-hidden /> {t('pro3.pharm.rowOk')}
                        </Badge>
                      ) : (
                        <span className="flex flex-col items-end gap-1">
                          {r.errors.map((errKey) => (
                            <Badge key={errKey} variant="outline" className="rounded-full border-destructive/40 bg-destructive/10 px-3 py-1 text-sm font-semibold text-destructive">
                              <AlertTriangle className="me-1 h-4 w-4" aria-hidden /> {t(errKey)}
                            </Badge>
                          ))}
                        </span>
                      )}
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 border-t min-[480px]:grid-cols-3 border-sw-hairline pt-3 text-base">
                      <div>
                        <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.quantity')}</dt>
                        <dd className="text-xl font-bold tabular-nums text-sw-forest">{r.quantity || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.mrp')}</dt>
                        <dd className="font-bold tabular-nums">{r.mrp ? formatINR(toPaise(r.mrp)) : '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.sellPrice')}</dt>
                        <dd className="font-bold tabular-nums">{r.sellingPrice ? formatINR(toPaise(r.sellingPrice)) : '—'}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
              {rows.length > 10 && (
                <Button type="button" variant="outline" className="rounded-full mt-3 min-h-12" onClick={() => setShowAllRows((v) => !v)}>
                  {showAllRows ? t('fix3.showLess') : t('fix3.showAllRows', { n: rows.length })}
                </Button>
              )}

              <div className="ph-actionbar relative z-0 flex flex-wrap items-center gap-2 rounded-[20px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] justify-between">
                <Button variant="ghost" size="sm" onClick={reset}>
                  <RefreshCw className="h-4 w-4 me-1.5" /> {t('csvImport.chooseAnother')}
                </Button>
                <ArrowButton onClick={importRows} disabled={submitting || validCount === 0} aria-busy={submitting}>
                  {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <UploadCloud className="h-5 w-5" aria-hidden />}
                  {t('csvImport.importBtn', { n: validCount })}
                </ArrowButton>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* Empty hint when no file chosen */}
      {!result && rows.length === 0 && (
        <EmptyArt kind="import" title={t('csvImport.emptyTitle')} sub={t('csvImport.emptyMsg')}
          action={<ArrowButton onClick={downloadTemplate}>{t('csvImport.template')}</ArrowButton>} />
      )}

      {/* Result */}
      {result && (
        <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('csvImport.resultTitle')}
            </CardTitle>
            <CardDescription>{t('csvImport.resultDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="min-w-0 space-y-6">
            <StatHero
              tone={result.imported > 0 ? 'forest' : 'danger'}
              icon={<CheckCircle2 className="h-5 w-5" aria-hidden />}
              label={t('csvImport.imported')}
              value={result.imported}
              sub={`${t('csvImport.skipped')}: ${result.skipped} · ${t('csvImport.newMedicines')}: ${result.newMedicines.length}`}
            />
            <div className="grid grid-cols-1 gap-px overflow-hidden min-[480px]:grid-cols-3 rounded-[20px] border border-sw-hairline bg-sw-hairline">
              <div className="min-w-0 bg-sw-card p-4 text-sw-forest">
                <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.imported')}</div>
                <div className="break-words text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em]">{result.imported}</div>
              </div>
              <div className="min-w-0 bg-sw-card p-4 text-destructive">
                <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.skipped')}</div>
                <div className="break-words text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em]">{result.skipped}</div>
              </div>
              <div className="min-w-0 bg-sw-lime p-4 text-sw-forest">
                <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('csvImport.newMedicines')}</div>
                <div className="break-words text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em]">{result.newMedicines.length}</div>
              </div>
            </div>

            {result.newMedicines.length > 0 && (
              <div className="rounded-[20px] border border-sw-lime bg-sw-mint p-4 text-base text-sw-forest">
                <div className="rounded-full font-medium mb-1 flex items-center gap-1"><AlertTriangle className="h-4 w-4" /> {t('csvImport.newMedsNote')}</div>
                <ul className="list-disc space-y-1 ps-5">
                  {result.newMedicines.slice(0, 10).map((m) => (
                    <li key={m.id}><span className="rounded-full font-bold">{m.name}</span> <span className="text-sw-muted">· {t('pro3.pharm.addedToCatalogue')}</span></li>
                  ))}
                  {result.newMedicines.length > 10 && <li className="text-sw-muted">{t('pro3.pharm.andMore', { n: result.newMedicines.length - 10 })}</li>}
                </ul>
              </div>
            )}

            {result.errors.length > 0 && (
              <div>
                <div className="text-base font-bold mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-destructive" /> {t('csvImport.errorsTitle')} ({result.errors.length})
                </div>
                <ul className="nested-scroll max-h-80 space-y-2 overflow-y-auto pe-1">
                  {result.errors.slice(0, 100).map((e, i) => (
                    <li key={i} className="ph-rowcard flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[20px] border border-destructive/30 bg-destructive/5 px-3 py-2">
                      <span className="text-sm font-semibold tabular-nums text-sw-muted">{t('pro3.pharm.rowLabel', { n: e.row })}</span>
                      <span className="font-semibold text-sw-forest">{e.data?.medicineName || '—'}</span>
                      <span className="text-base text-destructive">{e.message}</span>
                    </li>
                  ))}
                </ul>
                {result.errors.length > 100 && (
                  <p className="text-sm text-sw-muted mt-1">{t('csvImport.moreErrors', { n: result.errors.length - 100 })}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t">
              <Button variant="outline" onClick={reset}>
                <UploadCloud className="h-4 w-4 me-1.5" /> {t('csvImport.importAnother')}
              </Button>
              <ArrowButton onClick={() => setView('ph-inventory')}>
                <Package className="h-5 w-5" aria-hidden /> {t('csvImport.viewInventory')}
              </ArrowButton>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
