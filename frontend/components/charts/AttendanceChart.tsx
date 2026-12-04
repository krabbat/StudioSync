'use client'

import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts'
import { motion } from 'framer-motion'
import { useTranslations } from 'next-intl'

interface AttendanceChartProps {
  data: Array<{ name: string; value: number }>
}

const COLORS = ['hsl(var(--success))', 'hsl(var(--warning))', 'hsl(var(--destructive))', 'hsl(var(--muted-foreground))']

export function AttendanceChart({ data }: AttendanceChartProps) {
  const t = useTranslations('Charts')
  const statusLabels: Record<string, string> = {
    attended: t('attended'),
    canceled: t('canceled'),
    cancelled: t('canceled'),
    'no-show': t('noShow'),
    no_show: t('noShow'),
    scheduled: t('scheduled')
  }
  const localizedData = data.map(item => ({
    ...item,
    name: statusLabels[item.name.toLowerCase()] || item.name
  }))
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card px-4 py-2 rounded-design-control shadow-design-raised border border-border">
          <p className="text-sm font-semibold text-foreground">{payload[0].name}</p>
          <p className="text-xs text-secondary-foreground">{t('lessonCount', {count: payload[0].value})}</p>
        </div>
      )
    }
    return null
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="w-full h-full flex items-center justify-center"
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={localizedData}
            cx="50%"
            cy="50%"
            innerRadius={60}
            outerRadius={90}
            fill="hsl(var(--information, var(--primary)))"
            paddingAngle={5}
            dataKey="value"
            animationDuration={1000}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<CustomTooltip />} />
          <Legend
            wrapperStyle={{ fontSize: 'calc(12px * var(--design-type-scale, 1))', fontFamily: 'inherit' }}
            iconType="circle"
          />
        </PieChart>
      </ResponsiveContainer>
    </motion.div>
  )
}
