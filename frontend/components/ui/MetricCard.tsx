import type { ReactNode } from 'react';

// --- Metric Card Component ---
interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: { value: string; positive: boolean };
  icon: ReactNode;
  color?: "blue" | "green" | "purple" | "orange" | "red";
  onClick?: () => void;
  className?: string;
}

export default function MetricCard({
  title,
  value,
  subtitle,
  trend,
  icon,
  color = "blue",
  onClick,
  className,
}: MetricCardProps) {
  const colorClasses = {
    blue: "bg-information-soft text-information",
    green: "bg-success-soft text-success",
    purple: "bg-accent text-accent-foreground",
    orange: "bg-warning-soft text-warning",
    red: "bg-error-soft text-error",
  };

  return (
    <div
      onClick={onClick}
      className={`flex flex-1 flex-col workspace-panel workspace-inset hover:shadow-design-raised transition-all ${onClick ? "cursor-pointer hover:scale-[1.02]" : ""} ${className || ""}`}
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2 break-words">
            {title}
          </p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <h3 className="text-3xl font-black text-foreground">{value}</h3>
            {subtitle && <span className="text-sm font-bold text-muted-foreground">{subtitle}</span>}
          </div>
        </div>
        <div
          className={`shrink-0 w-12 h-12 rounded-design-control ${colorClasses[color]} flex items-center justify-center shadow-design`}
        >
          {icon}
        </div>
      </div>
      {trend && (
        <div
          className={`mt-auto flex items-center gap-1.5 text-xs font-bold ${trend.positive ? "text-success" : "text-error"}`}
        >
          <span>{trend.positive ? "↑" : "↓"}</span>
          <span>{trend.value}</span>
        </div>
      )}
    </div>
  );
}

