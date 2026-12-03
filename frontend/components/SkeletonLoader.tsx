'use client'

import { motion } from 'framer-motion'

export function MetricCardSkeleton() {
  return (
    <div className="bg-card rounded-design-group p-6 border border-border shadow-design">
      <div className="animate-pulse space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-4 bg-accent rounded w-24"></div>
          <div className="h-8 w-8 bg-accent rounded-design-control"></div>
        </div>
        <div className="h-8 bg-accent rounded w-20"></div>
        <div className="h-3 bg-accent rounded w-16"></div>
      </div>
    </div>
  )
}

export function ChartCardSkeleton() {
  return (
    <div className="bg-card rounded-design-group p-6 border border-border shadow-design">
      <div className="animate-pulse space-y-4">
        <div className="h-6 bg-accent rounded w-32"></div>
        <div className="h-64 bg-muted rounded-design-control"></div>
      </div>
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-4 pb-12 space-y-8">
      {/* Metric cards skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {[...Array(4)].map((_, i) => (
          <MetricCardSkeleton key={i} />
        ))}
      </div>

      {/* Chart skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[...Array(2)].map((_, i) => (
          <ChartCardSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}

interface SkeletonProps {
  className?: string
  variant?: 'text' | 'rectangular' | 'circular'
  width?: string | number
  height?: string | number
  animation?: 'pulse' | 'wave'
}

export function Skeleton({
  className = '',
  variant = 'rectangular',
  width,
  height,
  animation = 'pulse'
}: SkeletonProps) {
  const baseClasses = 'bg-accent'
  const variantClasses = {
    text: 'rounded h-4',
    rectangular: 'rounded-design-control',
    circular: 'rounded-full'
  }

  const animationClasses = {
    pulse: 'animate-pulse',
    wave: 'shimmer'
  }

  const style = {
    width: width || '100%',
    height: height || (variant === 'text' ? '1rem' : '100%')
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className={`${baseClasses} ${variantClasses[variant]} ${animationClasses[animation]} ${className}`}
      style={style}
    />
  )
}
