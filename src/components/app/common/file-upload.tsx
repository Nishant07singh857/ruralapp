'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import {
  Upload, Loader2, FileText, X, ImageIcon, AlertCircle, CheckCircle2,
} from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'

export interface FileUploadProps {
  accept?: string // e.g. "image/*,application/pdf"
  maxSizeMB?: number
  bucket?: string // storage bucket name (informational â€” used for logging)
  onChange?: (result: { url: string; path: string; name: string; size: number; type: string } | null) => void
  // For controlled use: pass an existing URL (e.g. when editing)
  value?: string | null
  label?: string
  // endpoint path under /api/v1 â€” defaults to '/uploads/prescription'
  endpoint?: string
  disabled?: boolean
  // Hint shown under the dropzone
  hint?: string
  className?: string
}

interface UploadResponse {
  url: string
  path: string
  name?: string
  size?: number
  type?: string
}

function compressImage(file: File, maxWidth = 1200, quality = 0.7): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return resolve(file);
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob) return resolve(file);
          resolve(new File([blob], file.name, { type: file.type, lastModified: Date.now() }));
        }, file.type, quality);
      };
      img.onerror = (error) => reject(error);
    };
    reader.onerror = (error) => reject(error);
  });
}

export function FileUpload({
  accept = 'image/*,application/pdf',
  maxSizeMB = 10,
  bucket = 'prescriptions',
  onChange,
  value,
  label,
  endpoint = '/uploads/prescription',
  disabled,
  hint,
  className,
}: FileUploadProps) {
  const t = useT()
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [dragOver, setDragOver] = React.useState(false)
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(value ?? null)
  const [previewType, setPreviewType] = React.useState<'image' | 'pdf' | null>(null)
  const [fileName, setFileName] = React.useState<string | null>(null)
  const [uploadedUrl, setUploadedUrl] = React.useState<string | null>(value ?? null)
  const [error, setError] = React.useState<string | null>(null)

  // Sync external value prop
  React.useEffect(() => {
    if (value !== undefined) {
      setUploadedUrl(value)
      if (value) {
        setPreviewUrl(value)
        setPreviewType(value.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image')
      } else {
        setPreviewUrl(null)
        setPreviewType(null)
        setFileName(null)
      }
    }
  }, [value])

  const validate = (file: File): string | null => {
    if (file.size > maxSizeMB * 1024 * 1024) {
      return t('upload.tooLarge', { size: maxSizeMB })
    }
    // Accept-check
    const accepted = accept.split(',').map((a) => a.trim()).filter(Boolean)
    if (accepted.length > 0) {
      const matches = accepted.some((rule) => {
        if (rule.endsWith('/*')) {
          const prefix = rule.slice(0, -1)
          return file.type.startsWith(prefix)
        }
        if (rule.startsWith('.')) {
          return file.name.toLowerCase().endsWith(rule.toLowerCase())
        }
        return file.type === rule || file.name.toLowerCase() === rule.toLowerCase()
      })
      if (!matches) return t('upload.wrongType')
    }
    return null
  }

  const handleFile = async (file: File) => {
    setError(null)
    const v = validate(file)
    if (v) {
      setError(v)
      toast.error(v)
      return
    }

    // Build local preview for image
    if (file.type.startsWith('image/')) {
      try {
        const reader = new FileReader()
        reader.onload = () => {
          setPreviewUrl(reader.result as string)
          setPreviewType('image')
        }
        reader.readAsDataURL(file)
      } catch {}
    } else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      setPreviewType('pdf')
      setPreviewUrl(null)
    } else {
      setPreviewType(null)
      setPreviewUrl(null)
    }
    setFileName(file.name)

    // Upload
    setUploading(true)
    setProgress(5)
    try {
      // Simulate incremental progress so users see motion
      const ticker = setInterval(() => {
        setProgress((p) => (p < 90 ? p + Math.random() * 12 : p))
      }, 150)
      const form = new FormData()
      form.append('file', file)
      form.append('bucket', bucket)
      const res = await fetch(`/api/v1${endpoint}`, {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      })
      clearInterval(ticker)
      setProgress(100)
      const text = await res.text()
      let json: any
      try { json = text ? JSON.parse(text) : {} } catch { throw new Error('Invalid response from upload API') }
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || `Upload failed (${res.status})`)
      }
      const data = json.data as UploadResponse
      setUploadedUrl(data.url)
      toast.success(t('upload.uploaded'))
      if (onChange) {
        onChange({
          url: data.url,
          path: data.path,
          name: file.name,
          size: file.size,
          type: file.type,
        })
      }
    } catch (e: any) {
      setError(friendlyError(e, t('upload.failed')))
      toast.error(friendlyError(e, t('upload.failed')))
      // Reset preview so user can retry
      setPreviewUrl(null)
      setPreviewType(null)
      setFileName(null)
      if (onChange) onChange(null)
    } finally {
      setTimeout(() => setProgress(0), 600)
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const onPickFile = () => {
    if (disabled) return
    fileInputRef.current?.click()
  }

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) handleFile(f)
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    if (disabled) return
    const f = e.dataTransfer.files?.[0]
    if (f) handleFile(f)
  }

  const remove = () => {
    setPreviewUrl(null)
    setPreviewType(null)
    setFileName(null)
    setUploadedUrl(null)
    setError(null)
    if (onChange) onChange(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return (
    <div className={`space-y-2 ${className || ''}`}>
      {label && (
        <label className="text-sm font-medium text-foreground">{label}</label>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={onInputChange}
        className="hidden"
        disabled={disabled}
        aria-label={t('upload.selectFile')}
      />

      {/* Preview state â€” already uploaded */}
      {uploadedUrl && !uploading ? (
        <Card className="border-border bg-secondary">
          <CardContent className="p-3 flex items-center gap-3">
            {previewType === 'image' && previewUrl ? (
              <img
                src={previewUrl}
                alt={fileName || 'uploaded file'}
                width={64}
                height={64}
                loading="lazy"
                decoding="async"
                className="h-16 w-16 object-cover rounded-card border bg-background"
              />
            ) : previewType === 'pdf' ? (
              <div className="h-16 w-16 rounded-card border bg-white flex items-center justify-center text-destructive">
                <FileText className="h-7 w-7" />
              </div>
            ) : (
              <div className="h-16 w-16 rounded-card border bg-muted flex items-center justify-center text-success">
                <CheckCircle2 className="h-7 w-7" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{fileName || t('upload.uploaded')}</div>
              <a
                href={uploadedUrl}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-semibold text-primary hover:underline inline-flex min-h-12 items-center gap-1 py-2"
              >
                {t('upload.viewFile')} â†—
              </a>
            </div>
            {!disabled && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={onPickFile} aria-label={t('upload.replace')} className="min-h-12 rounded-full px-4">
                  <Upload className="h-4 w-4" aria-hidden /> {t('upload.replace')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={remove} aria-label={t('upload.remove')} className="min-h-12 rounded-full px-4">
                  <X className="h-4 w-4" aria-hidden /> {t('upload.remove')}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        /* Dropzone state */
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          onClick={onPickFile}
          onKeyDown={(e) => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) onPickFile() }}
          onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          aria-label={t('upload.dropzone')}
          aria-disabled={disabled || undefined}
          className={`rounded-sheet border-2 border-dashed transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring p-5 text-center cursor-pointer ${
            disabled ? 'opacity-60 cursor-not-allowed' :
            dragOver ? 'border-primary bg-primary/5' :
            error ? 'border-destructive/40 bg-destructive/10' :
            'border-border hover:border-primary/40 hover:bg-muted/30'
          }`}
        >
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            {uploading ? (
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            ) : error ? (
              <AlertCircle className="h-8 w-8 text-destructive" />
            ) : (
              <div className="h-10 w-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                <Upload className="h-5 w-5" />
              </div>
            )}
            <div className="text-sm font-medium text-foreground">
              {uploading ? t('upload.uploading') : t('upload.dropzone')}
            </div>
            <div className="text-sm">{hint || t('upload.dropzoneHint', { size: maxSizeMB })}</div>
          </div>
        </div>
      )}

      {uploading && progress > 0 && (
        <div className="space-y-1">
          <Progress value={progress} className="h-1.5" />
          <div className="text-sm text-muted-foreground text-right">{Math.round(progress)}%</div>
        </div>
      )}

      {error && (
        <p className="text-sm font-medium text-destructive flex items-start gap-1.5" role="alert">
          <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}

