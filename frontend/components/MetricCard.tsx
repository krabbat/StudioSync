interface MetricCardProps {
    title: string
    value: string | number
    subtitle?: string
    trend?: {
        value: string
        positive: boolean
    }
    color: 'green' | 'yellow' | 'red' | 'blue'
    icon?: string
    onClick?: () => void
    className?: string
}

export default function MetricCard({ title, value, subtitle, trend, color, icon, onClick, className }: MetricCardProps) {
    const colorClasses = {
        green: 'border-l-4 border-success bg-gradient-to-br from-success-soft to-card',
        yellow: 'border-l-4 border-warning bg-gradient-to-br from-warning-soft to-card',
        red: 'border-l-4 border-error bg-gradient-to-br from-error-soft to-card',
        blue: 'border-l-4 border-information bg-gradient-to-br from-information-soft to-card',
    }

    return (
        <div
            onClick={onClick}
            className={`p-design-6 rounded-design-panel border bg-card shadow-design hover:shadow-design transition-shadow min-h-[170px] flex flex-col justify-between ${colorClasses[color]} ${onClick ? 'cursor-pointer hover:scale-[1.02] transition-transform' : ''} ${className || ''}`}
        >
            <div className="flex flex-col space-y-3">
                {/* Icon at top left */}
                {icon && (
                    <div className="text-3xl opacity-50 w-fit">
                        {icon}
                    </div>
                )}

                {/* Title */}
                <p className="text-sm font-medium text-secondary-foreground uppercase tracking-wide">{title}</p>

                {/* Value row */}
                <div className="flex items-baseline space-x-2">
                    <h3 className="text-3xl font-bold text-foreground">{value}</h3>
                    {subtitle && <span className="text-sm text-muted-foreground">{subtitle}</span>}
                </div>
            </div>

            {/* Trend row at bottom */}
            {trend && (
                <div className="flex items-center space-x-1 mt-auto">
                    <span className={trend.positive ? 'text-success' : 'text-error'}>
                        {trend.positive ? '↑' : '↓'}
                    </span>
                    <span className={`text-sm font-medium ${trend.positive ? 'text-success' : 'text-error'}`}>
                        {trend.value}
                    </span>
                </div>
            )}
        </div>
    )
}
