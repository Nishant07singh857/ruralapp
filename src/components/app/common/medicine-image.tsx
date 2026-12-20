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
// Clevaro sw-* tokens only (mint/sage/lime/cream tints, forest/olive ink).
const COLORS = [
  'bg-sw-mint text-sw-forest',
  'bg-sw-sage text-sw-forest',
  'bg-sw-lime text-sw-forest',
  'bg-sw-cream text-sw-olive',
  'bg-sw-mint text-sw-forest',
  'bg-sw-sage text-sw-forest',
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
        loading="lazy"
        sizes="(max-width: 640px) 96px, 128px"
        className={`shrink-0 rounded-card border border-sw-hairline bg-sw-sage object-cover ${imgSizeClasses[size]} ${className || ''}`}
      />
    )
  }
  // Colored initial-letter placeholder
  const initial = (name || '?').trim().charAt(0).toUpperCase()
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-card border border-sw-hairline font-semibold ${sizeClasses[size]} ${colorFor(name)} ${className || ''}`}
      aria-label={`Image of ${name}`}
      role="img"
    >
      <span className="flex flex-col items-center gap-1">
        <Pill className={size === 'lg' ? 'h-10 w-10' : size === 'md' ? 'h-6 w-6' : 'h-5 w-5'} aria-hidden />
        {size === 'lg' ? <span aria-hidden>{initial}</span> : null}
      </span>
    </div>
  )
}
