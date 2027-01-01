'use client'

import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'

/** Radius choices shared by search + parchi: min/default 50 km, widen
 *  to 100/200/500, or 10000 = Poora India (server sentinel). */
export const RADIUS_CHIP_OPTIONS = [50, 100, 200, 500, 10000] as const
export const INDIA_RADIUS_KM = 10000

export function RadiusChips({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (radiusKm: number) => void
  label?: string
}) {
  const t = useT()
  return (
    <div role="group" aria-label={label || t('parchi.radiusChipsLabel')} className="flex flex-wrap gap-2">
      {RADIUS_CHIP_OPTIONS.map((option) => {
        const active = value === option
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={cn(
              'pressable inline-flex min-h-12 items-center rounded-full border px-4 text-base font-semibold outline-none transition-[color,background-color,border-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
              active
                ? 'border-sw-forest bg-sw-forest text-sw-lime'
                : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage',
            )}
          >
            {option === INDIA_RADIUS_KM ? t('parchi.radiusIndia') : `${option} km`}
          </button>
        )
      })}
    </div>
  )
}
