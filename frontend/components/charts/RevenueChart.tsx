'use client'

import { LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { motion } from 'framer-motion'
import { useStudioFormatting } from '@/lib/useStudioFormatting'

interface RevenueChartProps {
  data: Array<{ month: string; revenue: number }>
  variant?: 'line' | 'area'
}

export function RevenueChart({ data, variant = 'area' }: RevenueChartProps) {
  const { money, compactMoney, monthLabel } = useStudioFormatting()
  const localizedData = data.map(point => ({ ...point, month: monthLabel(point.month) }))
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card px-4 py-2 rounded-design-control shadow-design-raised border border-border">
          <p className="text-sm font-semibold text-foreground">{money(payload[0].value)}</p>
          <p className="text-xs text-secondary-foreground">{payload[0].payload.month}</p>
        </div>
      )
    }
    return null
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="w-full h-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        {variant === 'area' ? (
          <AreaChart data={localizedData}>
            <defs>
              <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(var(--design-primary-text, var(--primary)))" stopOpacity={0.3} />
                <stop offset="95%" stopColor="hsl(var(--design-primary-text, var(--primary)))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="month"
              stroke="hsl(var(--muted-foreground))"
              style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
            />
            <YAxis
              stroke="hsl(var(--muted-foreground))"
              style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
              tickFormatter={(value) => compactMoney(value)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke="hsl(var(--design-primary-text, var(--primary)))"
              strokeWidth={3}
              fill="url(#revenueGradient)"
              animationDuration={1000}
            />
          </AreaChart>
        ) : (
          <LineChart data={localizedData}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="month"
              stroke="hsl(var(--muted-foreground))"
              style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
            />
            <YAxis
              stroke="hsl(var(--muted-foreground))"
              style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
              tickFormatter={(value) => compactMoney(value)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Line
              type="monotone"
              dataKey="revenue"
              stroke="hsl(var(--design-primary-text, var(--primary)))"
              strokeWidth={3}
              dot={{ fill: 'hsl(var(--design-primary-text, var(--primary)))', r: 4 }}
              activeDot={{ r: 6 }}
              animationDuration={1000}
            />
          </LineChart>
        )}
      </ResponsiveContainer>
    </motion.div>
  )
}
