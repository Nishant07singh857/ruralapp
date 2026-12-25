'use client'

// Shared accessible confirm dialog (panel audit 2026-12-25): replaces
// native window.confirm/window.prompt across signed-in panels — those
// are unstyled, blocking, and their OK/Cancel labels ignore the app
// language. Usage:
//   const { confirm, confirmDialog } = useConfirm()
//   if (!(await confirm(t('...')))) return
//   ...render {confirmDialog} once in the component's JSX.
// Radix AlertDialog gives focus trap, Escape-to-cancel, focus restore
// and aria-modal for free; Cancel is the safe default focus.

import * as React from 'react'
import { X } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DialogClose } from '@/components/ui/dialog'
import { SheetClose } from '@/components/ui/sheet'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'

interface ConfirmRequest {
  message: string
  confirmLabel?: string
  destructive?: boolean
  resolve: (ok: boolean) => void
}

export function useConfirm() {
  const t = useT()
  const [request, setRequest] = React.useState<ConfirmRequest | null>(null)

  const confirm = React.useCallback(
    (message: string, opts?: { confirmLabel?: string; destructive?: boolean }) =>
      new Promise<boolean>((resolve) => {
        setRequest({ message, confirmLabel: opts?.confirmLabel, destructive: opts?.destructive, resolve })
      }),
    [],
  )

  const settle = (ok: boolean) => {
    request?.resolve(ok)
    setRequest(null)
  }

  const confirmDialog = request ? (
    <AlertDialog open onOpenChange={(open) => { if (!open) settle(false) }}>
      <AlertDialogContent className="ph-sec ph-dialog rounded-sheet border-sw-hairline bg-sw-cream text-sw-ink">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-start text-lg leading-snug">
            {request.message}
          </AlertDialogTitle>
          <AlertDialogDescription className="sr-only">
            {request.message}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base font-bold">
            {t('common.cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => settle(true)}
            // Inline: the default variant's green gradient image
            // otherwise paints over bg-destructive (class order in
            // the generated stylesheet is not guaranteed).
            style={request.destructive ? { backgroundImage: 'none' } : undefined}
            className={cn(
              'min-h-12 rounded-full px-5 text-base font-bold',
              // [background-image:none]: the default button variant
              // paints a green gradient image over bg-destructive,
              // so destructive confirms looked like primary actions.
              request.destructive &&
                'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            )}
          >
            {request.confirmLabel ?? t('common.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null

  return { confirm, confirmDialog }
}

const closeButtonClass =
  'absolute end-3 top-3 flex size-12 items-center justify-center rounded-full opacity-80 outline-none transition-opacity hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

/**
 * Localized dialog close (panel audit): ui/dialog's built-in close
 * carries a hardcoded English sr-only "Close". Panel dialogs render
 * <DialogContent showCloseButton={false}> plus this, so screen-reader
 * users hear common.close in the app language.
 */
export function LocalizedDialogClose() {
  const t = useT()
  return (
    <DialogClose className={closeButtonClass} aria-label={t('common.close')}>
      <X className="size-5" aria-hidden />
    </DialogClose>
  )
}

/**
 * Same for sheets: ui/sheet has no opt-out for its English close, so
 * panel sheets hide the primitive's direct-child close button via a
 * className selector ([&>button.pressable]:hidden) and render this.
 */
export function LocalizedSheetClose() {
  const t = useT()
  return (
    <SheetClose className={closeButtonClass} aria-label={t('common.close')}>
      <X className="size-5" aria-hidden />
    </SheetClose>
  )
}
