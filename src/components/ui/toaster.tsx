"use client"

import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

import { CheckCircle2, AlertCircle, AlertTriangle, Info } from "lucide-react"

function ToastStatusIcon({ variant }: { variant?: string | null }) {
  switch (variant) {
    case "destructive":
      return (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
          <AlertCircle className="h-4 w-4" />
        </div>
      )
    case "success":
      return (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
          <CheckCircle2 className="h-4 w-4" />
        </div>
      )
    case "warning":
      return (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
          <AlertTriangle className="h-4 w-4" />
        </div>
      )
    default:
      return (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
          <Info className="h-4 w-4" />
        </div>
      )
  }
}

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        return (
          <Toast key={id} variant={variant} {...props}>
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <ToastStatusIcon variant={variant} />
              <div className="grid gap-0.5 min-w-0">
                {title && <ToastTitle className="text-[13px] font-bold leading-snug">{title}</ToastTitle>}
                {description && (
                  <ToastDescription className="text-xs font-medium text-slate-600 group-[.destructive]:text-red-800 leading-snug">
                    {description}
                  </ToastDescription>
                )}
              </div>
            </div>
            {action}
            <ToastClose className="text-slate-400 hover:text-slate-700 group-[.destructive]:text-red-500 group-[.destructive]:hover:text-red-800" />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
