'use client'

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { motion } from 'framer-motion'
import { useStudioFormatting } from '@/lib/useStudioFormatting'
import { useTranslations } from 'next-intl'

interface StudentGrowthChartProps {
  data: Array<{ month: string; students: number }>
}

const COLORS = ['hsl(var(--design-primary-text, var(--primary)))', 'hsl(var(--information, var(--primary)))', 'hsl(var(--design-accent, var(--primary)))', 'hsl(var(--success))', 'hsl(var(--warning))', 'hsl(var(--destructive))']

export function StudentGrowthChart({ data }: StudentGrowthChartProps) {
  const t = useTranslations('Charts')
  const { monthLabel } = useStudioFormatting()
  const localizedData = data.map(point => ({ ...point, month: monthLabel(point.month) }))
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card px-4 py-2 rounded-design-control shadow-design-raised border border-border">
          <p className="text-sm font-semibold text-foreground">{t('studentCount', {count: payload[0].value})}</p>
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
      transition={{ duration: 0.5, delay: 0.1 }}
      className="w-full h-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={localizedData}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis
            dataKey="month"
            stroke="hsl(var(--muted-foreground))"
            style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
          />
          <YAxis
            stroke="hsl(var(--muted-foreground))"
            style={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
          />
          <Tooltip content={<CustomTooltip />} />
          <Bar
            dataKey="students"
            radius={[8, 8, 0, 0]}
            animationDuration={1000}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </motion.div>
  )
}
