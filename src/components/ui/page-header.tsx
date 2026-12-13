import * as React from "react"
import { cn } from "@/lib/utils"

interface PageHeaderProps {
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

export function PageHeader({ title, description, action, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 bg-white px-4 py-4 sm:px-6",
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 truncate">
          {title}
        </h1>
        {description && (
          <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  )
}
