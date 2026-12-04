'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'

// ============================================================================
// Types
// ============================================================================

export type StatusVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral'

export interface StatusBadgeProps {
  label: string
  variant?: StatusVariant
  showPulse?: boolean
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

// ============================================================================
// Variant Configuration
// ============================================================================

const variantConfig = {
  success: {
    bg: 'bg-success-soft',
    text: 'text-success',
    border: 'border-success/30',
    dot: 'bg-success',
  },
  warning: {
    bg: 'bg-warning-soft',
    text: 'text-warning',
    border: 'border-warning/30',
    dot: 'bg-warning',
  },
  error: {
    bg: 'bg-error-soft',
    text: 'text-error',
    border: 'border-error/30',
    dot: 'bg-error',
  },
  info: {
    bg: 'bg-information-soft',
    text: 'text-information',
    border: 'border-information/30',
    dot: 'bg-information',
  },
  neutral: {
    bg: 'bg-muted',
    text: 'text-muted-foreground',
    border: 'border-border',
    dot: 'bg-muted-foreground',
  },
}

const sizeConfig = {
  sm: {
    container: 'px-2 py-0.5 gap-1',
    text: 'text-design-9',
    dot: 'w-1 h-1',
  },
  md: {
    container: 'px-2.5 py-1 gap-1.5',
    text: 'text-design-10',
    dot: 'w-1.5 h-1.5',
  },
  lg: {
    container: 'px-3 py-1.5 gap-2',
    text: 'text-xs',
    dot: 'w-2 h-2',
  },
}

// ============================================================================
// StatusBadge Component
// ============================================================================

export function StatusBadge({
  label,
  variant = 'neutral',
  showPulse = false,
  size = 'md',
  className = '',
}: StatusBadgeProps) {
  const config = variantConfig[variant]
  const sizing = sizeConfig[size]

  return (
    <span
      className={`
        inline-flex items-center ${sizing.container} rounded-full
        ${sizing.text} font-bold uppercase tracking-wide
        ${config.bg} ${config.text} border ${config.border}
        ${className}
      `}
    >
      {showPulse && (
        <div
          className={`${sizing.dot} rounded-full ${config.dot} ${showPulse ? 'animate-pulse' : ''}`}
        />
      )}
      {label}
    </span>
  )
}

// ============================================================================
// Convenience Components
// ============================================================================

export function ActiveBadge({ className = '' }: { className?: string }) {
  const tr = useTranslations('StatusBadges')
  return (
    <StatusBadge
      label={tr('active')}
      variant="success"
      showPulse={true}
      className={className}
    />
  )
}

export function InactiveBadge({ className = '' }: { className?: string }) {
  const tr = useTranslations('StatusBadges')
  return (
    <StatusBadge
      label={tr('inactive')}
      variant="neutral"
      showPulse={false}
      className={className}
    />
  )
}

export function PendingBadge({ className = '' }: { className?: string }) {
  const tr = useTranslations('StatusBadges')
  return (
    <StatusBadge
      label={tr('pending')}
      variant="warning"
      showPulse={true}
      className={className}
    />
  )
}

export function ErrorBadge({ className = '' }: { className?: string }) {
  const tr = useTranslations('StatusBadges')
  return (
    <StatusBadge
      label={tr('error')}
      variant="error"
      showPulse={false}
      className={className}
    />
  )
}
