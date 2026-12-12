'use client'

import * as React from 'react'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  UploadCloud, ArrowLeft, Download, FileSpreadsheet, Loader2, CheckCircle2,
  AlertTriangle, Package, RefreshCw, Pill,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
const TEMPLATE_SAMPLE: Omit<CsvRow, 'rowNumber' | 'errors'>[] = [
  { medicineName: 'Crocin 500mg', batchNumber: 'CRO2501A', expiryDate: '2026-12-31', quantity: 50, mrp: 30, sellingPrice: 28 },
  { medicineName: 'Azithral 500', batchNumber: 'AZI2502B', expiryDate: '2027-03-31', quantity: 20, mrp: 120, sellingPrice: 115 },
  { medicineName: 'Glycomet 500', batchNumber: 'GLY2503C', expiryDate: '2026-08-15', quantity: 30, mrp: 65, sellingPrice: 62 },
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

  if (!medicineName) errors.push('medicineName required')
  if (!expiryDate) errors.push('expiryDate required')
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push('expiryDate must be YYYY-MM-DD')
  else {
    const d = new Date(expiryDate + 'T00:00:00Z')
    if (Number.isNaN(d.getTime())) errors.push('invalid expiryDate')
    else if (d.getTime() <= Date.now()) errors.push('expiryDate must be future')
  }

  const quantity = parseInt(qtyRaw, 10)
  if (Number.isNaN(quantity) || quantity < 0) errors.push('quantity must be ≥ 0')
  const mrp = parseFloat(mrpRaw)
  if (Number.isNaN(mrp) || mrp <= 0) errors.push('mrp must be > 0')
  const sellingPrice = parseFloat(sellRaw)
  if (Number.isNaN(sellingPrice) || sellingPrice <= 0) errors.push('sellingPrice must be > 0')
  if (!Number.isNaN(sellingPrice) && !Number.isNaN(mrp) && sellingPrice > mrp) errors.push('sellingPrice > MRP')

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
  const [result, setResult] = React.useState<ImportResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)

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
      toast.error('Please upload a .csv file.')
      return
    }
    if (f.size > 5 * 1024 * 1024) {
      toast.error('File too large (max 5MB).')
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
      toast.error('No pharmacy linked to your account')
      return
    }
    const validRows = rows.filter((r) => r.errors.length === 0)
    if (validRows.length === 0) {
      toast.error('No valid rows to import. Fix errors and try again.')
      return
    }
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
      try { json = JSON.parse(text) } catch { throw new Error('Invalid response from import API') }
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Import request failed')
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
      setError(e?.message || 'Import failed')
      toast.error(e?.message || 'Import failed')
    } finally {
      setSubmitting(false)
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
    return <ErrorState title="No pharmacy linked" message="Contact an admin to link your pharmacy before importing inventory." />
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <UploadCloud className="h-5 w-5 text-primary" />
            {t('csvImport.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('csvImport.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setView('ph-inventory')}>
            <ArrowLeft className="h-4 w-4 mr-1.5" /> {t('common.back')}
          </Button>
          <Button variant="outline" size="sm" onClick={downloadTemplate}>
            <Download className="h-4 w-4 mr-1.5" /> {t('csvImport.template')}
          </Button>
        </div>
      </div>

      {/* Compliance banner */}
      <div className="rounded-lg border border-border bg-secondary p-3 flex items-start gap-3 text-warning">
        <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-medium text-sm">{t('csvImport.complianceTitle')}</div>
          <p className="text-xs leading-relaxed">{t('csvImport.complianceBody')}</p>
        </div>
      </div>

      {/* Dropzone */}
      {!result && (
        <Card>
          <CardContent className="p-4">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInputRef.current?.click()}
              className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition ${dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/60 hover:bg-muted/30'}`}
              aria-label={t('csvImport.dropzone')}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={onInputChange}
                className="hidden"
              />
              <FileSpreadsheet className={`h-10 w-10 mx-auto mb-2 ${dragOver ? 'text-primary' : 'text-muted-foreground'}`} />
              <div className="text-sm font-medium">
                {fileName ? fileName : t('csvImport.dropzone')}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card><CardContent className="p-4 bg-muted/30 rounded-lg">
              <div className="text-xs text-muted-foreground">{t('csvImport.totalRows')}</div>
              <div className="text-2xl font-semibold tabular-nums">{rows.length}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
              <div className="text-xs opacity-80">{t('csvImport.validRows')}</div>
              <div className="text-2xl font-semibold tabular-nums">{validCount}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4 bg-destructive/10 text-destructive rounded-lg">
              <div className="text-xs opacity-80">{t('csvImport.invalidRows')}</div>
              <div className="text-2xl font-semibold tabular-nums">{invalidCount}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
              <div className="text-xs opacity-80">{t('csvImport.preview')}</div>
              <div className="text-2xl font-semibold tabular-nums">{Math.min(rows.length, 10)}/{rows.length}</div>
            </CardContent></Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Pill className="h-4 w-4 text-primary" /> {t('csvImport.previewTitle')}
              </CardTitle>
              <CardDescription className="text-xs">{t('csvImport.previewDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">#</TableHead>
                      <TableHead>Medicine</TableHead>
                      <TableHead>Batch</TableHead>
                      <TableHead>Expiry</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">MRP</TableHead>
                      <TableHead className="text-right">Sell</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, 10).map((r) => (
                      <TableRow key={r.rowNumber} className={r.errors.length > 0 ? 'bg-destructive/10' : ''}>
                        <TableCell className="text-xs text-muted-foreground">{r.rowNumber}</TableCell>
                        <TableCell className="font-medium truncate max-w-[160px]">{r.medicineName || '—'}</TableCell>
                        <TableCell className="text-xs">{r.batchNumber || '—'}</TableCell>
                        <TableCell className="text-xs">{r.expiryDate || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.quantity || '—'}</TableCell>
                        <TableCell className="text-right">{r.mrp ? formatINR(toPaise(r.mrp)) : '—'}</TableCell>
                        <TableCell className="text-right">{r.sellingPrice ? formatINR(toPaise(r.sellingPrice)) : '—'}</TableCell>
                        <TableCell>
                          {r.errors.length === 0 ? (
                            <Badge variant="outline" className="bg-secondary text-success border-border text-[13px]">
                              <CheckCircle2 className="h-3 w-3 mr-0.5" /> OK
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 text-[13px]" title={r.errors.join('; ')}>
                              <AlertTriangle className="h-3 w-3 mr-0.5" /> {r.errors[0]}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {rows.length > 10 && (
                <p className="text-[13px] text-muted-foreground mt-2">{t('csvImport.previewMore', { n: rows.length - 10 })}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                <Button variant="ghost" size="sm" onClick={reset}>
                  <RefreshCw className="h-4 w-4 mr-1.5" /> {t('csvImport.chooseAnother')}
                </Button>
                <Button onClick={importRows} disabled={submitting || validCount === 0}>
                  {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <UploadCloud className="h-4 w-4 mr-1.5" />}
                  {t('csvImport.importBtn', { n: validCount })}
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* Empty hint when no file chosen */}
      {!result && rows.length === 0 && (
        <EmptyState
          icon={Package}
          title={t('csvImport.emptyTitle')}
          message={t('csvImport.emptyMsg')}
          actionLabel={t('csvImport.template')}
          onAction={downloadTemplate}
        />
      )}

      {/* Result */}
      {result && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-success" /> {t('csvImport.resultTitle')}
            </CardTitle>
            <CardDescription>{t('csvImport.resultDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
                <div className="text-xs opacity-80">{t('csvImport.imported')}</div>
                <div className="text-2xl font-semibold tabular-nums">{result.imported}</div>
              </CardContent></Card>
              <Card><CardContent className="p-4 bg-destructive/10 text-destructive rounded-lg">
                <div className="text-xs opacity-80">{t('csvImport.skipped')}</div>
                <div className="text-2xl font-semibold tabular-nums">{result.skipped}</div>
              </CardContent></Card>
              <Card><CardContent className="p-4 bg-secondary text-warning rounded-lg">
                <div className="text-xs opacity-80">{t('csvImport.newMedicines')}</div>
                <div className="text-2xl font-semibold tabular-nums">{result.newMedicines.length}</div>
              </CardContent></Card>
            </div>

            {result.newMedicines.length > 0 && (
              <div className="rounded-md border border-border bg-secondary p-3 text-xs text-warning">
                <div className="font-medium mb-1 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> {t('csvImport.newMedsNote')}</div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {result.newMedicines.slice(0, 10).map((m) => (
                    <li key={m.id}><span className="font-medium">{m.name}</span> <span className="text-muted-foreground">· added to master catalogue — ask admin to enrich metadata (generic name, manufacturer, etc.)</span></li>
                  ))}
                  {result.newMedicines.length > 10 && <li className="text-muted-foreground">… and {result.newMedicines.length - 10} more</li>}
                </ul>
              </div>
            )}

            {result.errors.length > 0 && (
              <div>
                <div className="text-sm font-medium mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-destructive" /> {t('csvImport.errorsTitle')} ({result.errors.length})
                </div>
                <div className="rounded-md border max-h-64 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12">Row</TableHead>
                        <TableHead>Medicine</TableHead>
                        <TableHead>Issue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.errors.slice(0, 100).map((e, i) => (
                        <TableRow key={i}>
                          <TableCell className="text-xs tabular-nums">{e.row}</TableCell>
                          <TableCell className="text-xs">{e.data?.medicineName || '—'}</TableCell>
                          <TableCell className="text-xs text-destructive">{e.message}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {result.errors.length > 100 && (
                  <p className="text-[13px] text-muted-foreground mt-1">{t('csvImport.moreErrors', { n: result.errors.length - 100 })}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t">
              <Button variant="outline" onClick={reset}>
                <UploadCloud className="h-4 w-4 mr-1.5" /> {t('csvImport.importAnother')}
              </Button>
              <Button onClick={() => setView('ph-inventory')}>
                <Package className="h-4 w-4 mr-1.5" /> {t('csvImport.viewInventory')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
