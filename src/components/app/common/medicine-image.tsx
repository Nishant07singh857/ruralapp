'use client'

import * as React from 'react'
import Image from 'next/image'
import { Pill } from 'lucide-react'

interface MedicineImageProps {
  name: string
  imageUrl?: string | null
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeClasses: Record<NonNullable<MedicineImageProps['size']>, string> = {
  sm: 'h-10 w-10 text-sm',
  md: 'h-14 w-14 text-base',
  lg: 'h-24 w-24 sm:h-32 sm:w-32 text-2xl',
}

const imgSizeClasses: Record<NonNullable<MedicineImageProps['size']>, string> = {
  sm: 'h-10 w-10',
  md: 'h-14 w-14',
  lg: 'h-24 w-24 sm:h-32 sm:w-32',
}

// Pick a stable, soft healthcare-palette color from the medicine name.
// Aangan tokens only (neem/hal... see docs/DESIGN_SYSTEM.md).
const COLORS = [
  'bg-secondary text-success',
  'bg-secondary text-success',
  'bg-secondary text-warning',
  'bg-destructive/10 text-destructive',
  'bg-secondary text-info',
  'bg-secondary text-warning',
]

function colorFor(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return COLORS[hash % COLORS.length]
}

export function MedicineImage({ name, imageUrl, size = 'md', className }: MedicineImageProps) {
  if (imageUrl) {
    return (
      <Image
        src={imageUrl}
        alt={`Image of ${name}`}
        width={128}
        height={128}
        className={`rounded-lg object-cover bg-muted/30 border border-border/60 shrink-0 ${imgSizeClasses[size]} ${className || ''}`}
      />
    )
  }
  // Colored initial-letter placeholder
  const initial = (name || '?').trim().charAt(0).toUpperCase()
  return (
    <div
      className={`rounded-lg flex items-center justify-center font-bold shrink-0 border border-border/40 ${sizeClasses[size]} ${colorFor(name)} ${className || ''}`}
      aria-label={`Image of ${name}`}
      role="img"
    >
      {initial || <Pill className="h-5 w-5" />}
    </div>
  )
}
