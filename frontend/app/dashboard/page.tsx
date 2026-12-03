"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useUser } from "@/contexts/UserContext";
import { useDashboardStats, useDashboardAnalytics } from "@/hooks/useDashboardData";
import { useSettings } from "@/hooks/useSettings";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  Eye,
  EyeOff,
  TrendingUp,
  Users,
  Euro as DollarSignIcon,
  Calendar,
  GraduationCap,
  Music,
  Loader2,
  Settings,
  X,
  Check,
} from "lucide-react";
import { RevenueChart } from "@/components/charts/RevenueChart";
import { StudentGrowthChart } from "@/components/charts/StudentGrowthChart";
import { AttendanceChart } from "@/components/charts/AttendanceChart";
import { DashboardSkeleton } from "@/components/SkeletonLoader";
import { useLocale, useTranslations } from "next-intl";
import FamilyPortalPage from "./family/page";
import { useStudioFormatting } from "@/lib/useStudioFormatting";

// --- Types ---
type WidgetId =
  | "total_students"
  | "weekly_lessons"
  | "monthly_revenue"
  | "active_teachers"
  | "unpaid_invoices"
  | "invoice_pending"
  | "invoice_paid"
  | "invoice_overdue"
  | "avg_attendance"
  | "new_enquiries"
  | "trial_students"
  | "next_lesson"
  | "practice_goal"
  | "balance_due"
  | "my_students"
  | "lessons_today"
  | "hours_taught";

interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
}

// Default layouts by role
const DEFAULT_WIDGETS: Record<string, WidgetConfig[]> = {
  admin: [
    { id: "total_students", visible: true },
    { id: "weekly_lessons", visible: true },
    { id: "monthly_revenue", visible: true },
    { id: "active_teachers", visible: true },
    { id: "unpaid_invoices", visible: false },
    { id: "invoice_pending", visible: true },
    { id: "invoice_paid", visible: true },
    { id: "invoice_overdue", visible: true },
    { id: "avg_attendance", visible: false },
    { id: "new_enquiries", visible: false },
    { id: "trial_students", visible: false },
  ],
  teacher: [
    { id: "my_students", visible: true },
    { id: "lessons_today", visible: true },
    { id: "hours_taught", visible: true },
  ],
  student: [
    { id: "next_lesson", visible: true },
    { id: "practice_goal", visible: true },
    { id: "balance_due", visible: true },
  ],
};

// --- Metric Card Component ---
interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: { value: string; positive: boolean };
  icon: React.ReactNode;
  color?: "blue" | "green" | "purple" | "orange" | "red";
  onClick?: () => void;
  className?: string;
}

function MetricCard({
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

// --- Sortable Widget Component ---
interface SortableWidgetProps {
  widget: WidgetConfig;
  children: React.ReactNode;
  isEditing: boolean;
  onToggleVisibility: (id: WidgetId) => void;
}

function SortableWidget({ widget, children, isEditing, onToggleVisibility }: SortableWidgetProps) {
  const t = useTranslations("Dashboard");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
    disabled: !isEditing,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : 1,
  };

  if (!widget.visible && !isEditing) return null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative group flex min-w-0 flex-col ${!widget.visible ? "opacity-50 grayscale" : ""}`}
    >
      {children}

      {isEditing && (
        <div className="absolute top-2 right-2 flex items-center gap-2 z-20">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisibility(widget.id);
            }}
            className={`p-2 rounded-design-control shadow-design border transition-all ${widget.visible ? "bg-card hover:bg-accent" : "bg-muted hover:bg-accent"}`}
            title={widget.visible ? t("hideWidget") : t("showWidget")}
          >
            {widget.visible ? (
              <Eye className="w-4 h-4 text-secondary-foreground" />
            ) : (
              <EyeOff className="w-4 h-4 text-muted-foreground" />
            )}
          </button>
          <div
            {...attributes}
            {...listeners}
            className="p-2 bg-card rounded-design-control shadow-design border hover:bg-accent text-secondary-foreground cursor-grab active:cursor-grabbing"
          >
            <GripVertical className="w-4 h-4" />
          </div>
        </div>
      )}
    </div>
  );
}

// --- Main Page Component ---
export default function DashboardPage() {
  const {currentUser}=useUser();
  if(currentUser?.role==="parent") return <FamilyPortalPage/>;
  return <StudioDashboardPage/>;
}

function StudioDashboardPage() {
  const t = useTranslations("Dashboard");
  const { money } = useStudioFormatting();
  const router = useRouter();
  const { currentUser } = useUser();
  const { updateProfile } = useSettings();
  const { stats, loading, error } = useDashboardStats();
  const { analytics, loading: analyticsLoading } = useDashboardAnalytics();

  // State
  const [isEditing, setIsEditing] = useState(false);
  const [widgets, setWidgets] = useState<WidgetConfig[]>([]);

  // Sensors for DnD
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Load initial state
  useEffect(() => {
    const role = currentUser?.role || "admin";
    const roleDefaults = DEFAULT_WIDGETS[role] || DEFAULT_WIDGETS.admin;

    if (currentUser && currentUser.preferences && currentUser.preferences.dashboard_layout) {
      const savedLayout = currentUser.preferences.dashboard_layout as WidgetConfig[];
      if (Array.isArray(savedLayout)) {
        // Filter out any elements in savedLayout that are no longer in roleDefaults
        const filteredSaved = savedLayout.filter((s) => roleDefaults.some((def) => def.id === s.id));

        // Find items that are in defaults but NOT in savedLayout
        const missingFromSaved = roleDefaults.filter(
          (def) => !savedLayout.some((s) => s.id === def.id)
        );

        setWidgets([...filteredSaved, ...missingFromSaved]);
      } else {
        setWidgets(roleDefaults);
      }
    } else {
      setWidgets(roleDefaults);
    }
  }, [currentUser]);

  const handleSaveLayout = async () => {
    setIsEditing(false);
    try {
      await updateProfile({
        preferences: {
          ...currentUser?.preferences,
          dashboard_layout: widgets,
        },
      } as any);
    } catch (error) {
      console.error("Failed to save layout", error);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (active.id !== over?.id) {
      setWidgets((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over?.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const toggleWidgetVisibility = (id: WidgetId) => {
    setWidgets((prev) => prev.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  // --- Loading / Error States ---
  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error || !stats) {
    return (
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-12">
        <div className="p-6 bg-error-soft text-error rounded-design-group border border-error/30">
          <h3 className="font-bold text-lg mb-2">{t("loadErrorTitle")}</h3>
          <p>{t("loadErrorDescription")}</p>
        </div>
      </div>
    );
  }

  // Use analytics data if available, otherwise default to empty arrays to prevent crashes
  const revenueData = analytics?.revenue_trend || [];
  const studentGrowthData = analytics?.student_growth || [];
  const attendanceData = analytics?.attendance || [];

  const localizeTrend = (value: unknown): string => {
    const text = String(value ?? '')
    const match = /^([+-]?\d+)\s+new this month$/i.exec(text)
    if (match) return t('newThisMonth', { count: match[1] })
    switch (text.toLowerCase()) {
      case 'scheduled': return t('trendScheduled')
      case 'this month': return t('trendThisMonth')
      case 'active': return t('trendActive')
      case 'open invoices': return t('trendOpenInvoices')
      case 'last 30 days': return t('trendLast30Days')
      default: return text
    }
  }

  const overview = stats.overview;

  // Widgets mapped by ID
  const widgetComponents: Record<string, React.ReactNode> = {
    // Admin Widgets
    total_students: (
      <MetricCard
        title={t("totalStudents")}
        value={overview.total_students?.value || 0}
        subtitle={t("students")}
        trend={{
          value: localizeTrend(overview.total_students?.trend),
          positive: !!overview.total_students?.positive,
        }}
        color="blue"
        icon={<Users className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/students")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    weekly_lessons: (
      <MetricCard
        title={t("weeklyLessons")}
        value={overview.weekly_lessons?.value || 0}
        subtitle={t("scheduled")}
        trend={{
          value: localizeTrend(overview.weekly_lessons?.trend),
          positive: !!overview.weekly_lessons?.positive,
        }}
        color="blue"
        icon={<Calendar className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/schedule")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    monthly_revenue: (
      <MetricCard
        title={t("monthlyRevenue")}
        value={money(overview.monthly_revenue?.value || 0)}
        trend={{
          value: localizeTrend(overview.monthly_revenue?.trend),
          positive: !!overview.monthly_revenue?.positive,
        }}
        color="blue"
        icon={<DollarSignIcon className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    active_teachers: (
      <MetricCard
        title={t("activeInstructors")}
        value={overview.active_teachers?.value || 0}
        subtitle={t("instructors")}
        trend={{
          value: localizeTrend(overview.active_teachers?.trend),
          positive: !!overview.active_teachers?.positive,
        }}
        color="blue"
        icon={<GraduationCap className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/teachers")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    unpaid_invoices: (
      <MetricCard
        title={t("unpaidInvoices")}
        value={money(overview.unpaid_invoices?.value || 0)}
        subtitle={t("pendingAndOverdue")}
        trend={{
          value: localizeTrend(overview.unpaid_invoices?.trend),
          positive: !!overview.unpaid_invoices?.positive,
        }}
        color="red"
        icon={<DollarSignIcon className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    avg_attendance: (
      <MetricCard
        title={t("averageAttendance")}
        value={overview.avg_attendance?.value || "0%"}
        subtitle={t("engagement")}
        trend={{
          value: localizeTrend(overview.avg_attendance?.trend),
          positive: !!overview.avg_attendance?.positive,
        }}
        color="blue"
        icon={<TrendingUp className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    new_enquiries: (
      <MetricCard
        title={t("newEnquiries")}
        value={overview.new_enquiries?.value || 0}
        subtitle={t("newLeads")}
        trend={{
          value: localizeTrend(overview.new_enquiries?.trend),
          positive: !!overview.new_enquiries?.positive,
        }}
        color="blue"
        icon={<Music className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),

    trial_students: (
      <MetricCard
        title={t("trialStudents")}
        value={overview.trial_students?.value || 0}
        subtitle={t("trialStudentsHint")}
        color="blue"
        icon={<GraduationCap className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),

    // Admin invoice payment totals: all issued invoices in this studio.
    invoice_pending: (
      <MetricCard
        title={t("pendingInvoices")}
        value={money(overview.invoice_pending?.value || 0)}
        color="orange"
        icon={<DollarSignIcon className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    invoice_paid: (
      <MetricCard
        title={t("paidInvoices")}
        value={money(overview.invoice_paid?.value || 0)}
        color="green"
        icon={<Check className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    invoice_overdue: (
      <MetricCard
        title={t("overdueInvoices")}
        value={money(overview.invoice_overdue?.value || 0)}
        color="red"
        icon={<DollarSignIcon className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),

    // Teacher Widgets
    my_students: (
      <MetricCard
        title={t("myStudents")}
        value={overview.my_students?.value || 0}
        subtitle={t("active")}
        color="blue"
        icon={<Users className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/students")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    lessons_today: (
      <MetricCard
        title={t("todaySchedule")}
        value={overview.lessons_today?.value || 0}
        subtitle={t("lessons")}
        color="blue"
        icon={<Calendar className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/schedule")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    hours_taught: (
      <MetricCard
        title={t("hoursThisMonth")}
        value={overview.hours_taught?.value || 0}
        subtitle={t("hours")}
        color="blue"
        icon={<TrendingUp className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),

    // Student Widgets
    next_lesson: (
      <MetricCard
        title={t("nextLesson")}
        value={overview.next_lesson?.value || t("none")}
        subtitle={overview.next_lesson?.label || ""}
        color="blue"
        icon={<Music className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    practice_goal: (
      <MetricCard
        title={t("practiceGoal")}
        value={overview.practice_goal?.value || "3/5"}
        subtitle={overview.practice_goal?.label || t("daysThisWeek")}
        trend={
          String(overview.practice_goal?.value || "").includes("100")
            ? { value: t("goalAchieved"), positive: true }
            : { value: t("keepItUp"), positive: true }
        }
        color="blue"
        icon={<Check className="w-6 h-6" />}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
    balance_due: (
      <MetricCard
        title={t("balanceDue")}
        value={money(overview.balance_due?.value || 0)}
        subtitle={overview.balance_due?.label || t("allPaid")}
        color={Number(String(overview.balance_due?.value ?? 0).replace(/[^0-9.-]/g, "")) === 0 ? "blue" : "red"}
        icon={<DollarSignIcon className="w-6 h-6" />}
        onClick={() => !isEditing && router.push("/dashboard/billing")}
        className={isEditing ? "pointer-events-none" : ""}
      />
    ),
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-4">
        <div className="space-y-2">
          <h1 className="workspace-title">
            {t("dashboard")}
          </h1>
          <p className="workspace-description">
            {t("welcomeOverview", {name: currentUser?.first_name || t("user")})}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isEditing ? (
            <>
              <button
                onClick={() => {
                  setIsEditing(false);
                  const role = currentUser?.role || "admin";
                  const roleDefaults = DEFAULT_WIDGETS[role] || DEFAULT_WIDGETS.admin;

                  if (
                    currentUser &&
                    currentUser.preferences &&
                    currentUser.preferences.dashboard_layout
                  ) {
                    const savedLayout = currentUser.preferences.dashboard_layout as WidgetConfig[];
                    if (Array.isArray(savedLayout)) {
                      const filteredSaved = savedLayout.filter((s) =>
                        roleDefaults.some((def) => def.id === s.id)
                      );
                      const missingFromSaved = roleDefaults.filter(
                        (def) => !savedLayout.some((s) => s.id === def.id)
                      );
                      setWidgets([...filteredSaved, ...missingFromSaved]);
                    } else {
                      setWidgets(roleDefaults);
                    }
                  } else {
                    setWidgets(roleDefaults);
                  }
                }}
                className="px-5 py-3 bg-card border-2 border-border text-secondary-foreground rounded-design-control hover:bg-accent transition-all font-bold text-sm active:scale-95"
              >
                {t("cancel")}
              </button>
              <button
                onClick={handleSaveLayout}
                className="px-5 py-3 bg-primary text-primary-foreground rounded-design-control hover:bg-primary-hover transition-all font-bold text-sm shadow-design-raised active:scale-95"
              >
                {t("saveLayout")}
              </button>
            </>
          ) : (
            <button
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-2 px-5 py-3 bg-card border border-border text-secondary-foreground rounded-design-control hover:bg-accent transition-all font-bold text-sm shadow-design active:scale-95"
            >
              <Settings className="w-4 h-4" />
              {t("customize")}
            </button>
          )}
        </div>
      </header>

      {/* Editing Instructions */}
      {isEditing && (
        <div className="bg-information-soft border border-information/30 p-4 rounded-design-control flex items-center gap-3 animate-in fade-in duration-300">
          <div className="w-10 h-10 rounded-design-control bg-information-soft flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5 text-information" />
          </div>
          <p className="text-sm font-medium text-information">
            <strong>{t("customizationMode")}</strong> {t("customizationHelp")}
          </p>
        </div>
      )}

      {/* Draggable Grid */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={widgets.map((w) => w.id)} strategy={rectSortingStrategy}>
          <div className="grid auto-rows-fr items-stretch grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {widgets.map((widget) => (
              <SortableWidget
                key={widget.id}
                widget={widget}
                isEditing={isEditing}
                onToggleVisibility={toggleWidgetVisibility}
              >
                {widgetComponents[widget.id]}
              </SortableWidget>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {/* Analytics Section - Admin Only */}
      {currentUser?.role === "admin" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-black text-foreground tracking-tight">{t("analyticsOverview")}</h2>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Revenue Chart */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="bg-card rounded-design-group p-6 border border-border shadow-design hover:shadow-design transition-shadow"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-bold text-foreground">{t("revenueTrend")}</h3>
                  <p className="text-sm text-muted-foreground font-medium">{t("lastSixMonths")}</p>
                </div>
                <div className="w-12 h-12 rounded-design-control bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center shadow-design">
                  <DollarSignIcon className="w-6 h-6 text-white" />
                </div>
              </div>
              <div className="h-64">
                <RevenueChart data={revenueData} variant="area" />
              </div>
            </motion.div>

            {/* Student Growth Chart */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2 }}
              className="bg-card rounded-design-group p-6 border border-border shadow-design hover:shadow-design transition-shadow"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-bold text-foreground">{t("studentGrowth")}</h3>
                  <p className="text-sm text-muted-foreground font-medium">{t("monthlyEnrollment")}</p>
                </div>
                <div className="w-12 h-12 rounded-design-control bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center shadow-design">
                  <Users className="w-6 h-6 text-white" />
                </div>
              </div>
              <div className="h-64">
                <StudentGrowthChart data={studentGrowthData} />
              </div>
            </motion.div>

            {/* Attendance Chart */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.3 }}
              className="bg-card rounded-design-group p-6 border border-border shadow-design hover:shadow-design transition-shadow lg:col-span-2"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-bold text-foreground">{t("lessonAttendance")}</h3>
                  <p className="text-sm text-muted-foreground font-medium">{t("thisMonth")}</p>
                </div>
                <div className="w-12 h-12 rounded-design-control bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center shadow-design">
                  <TrendingUp className="w-6 h-6 text-white" />
                </div>
              </div>
              <div className="h-80">
                <AttendanceChart data={attendanceData} />
              </div>
            </motion.div>
          </div>
        </div>
      )}

      {/* Recent Activity */}
      {(currentUser?.role === "admin" || currentUser?.role === "teacher") && (
        <div className="bg-card p-8 rounded-design-group border border-border shadow-design">
          <h3 className="text-2xl font-black text-foreground mb-6">{t("recentActivity")}</h3>
          <ActivityList activities={stats.recent_activity} />
        </div>
      )}

      {/* Student Specific Content */}
      {currentUser?.role === "student" && (
        <div className="bg-card p-8 rounded-design-group border border-border shadow-design">
          <h3 className="text-2xl font-black text-foreground mb-6">{t("currentAssignments")}</h3>
          <div className="space-y-4">
            <div className="p-6 bg-muted rounded-design-control border border-border">
              <h4 className="font-bold text-foreground mb-2">{t("recentLessons")}</h4>
              <p className="text-sm text-secondary-foreground mb-4 font-medium">
                {t("lessonsInfo")}
              </p>
              <button
                onClick={() => router.push("/dashboard/lessons")}
                className="text-sm text-primary-text font-bold hover:text-primary-hover transition-colors flex items-center gap-1"
              >
                {t("viewAllLessons")} →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper for Activity List
function ActivityList({ activities }: { activities: any[] }) {
  const t = useTranslations("Dashboard");
  const locale = useLocale() === "en" ? "en-GB" : "de-DE";
  const dateOptions = { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" } as const;
  const timeOptions = { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" } as const;

  if (!activities || activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <div className="w-16 h-16 bg-muted rounded-design-group flex items-center justify-center border-2 border-dashed border-border mb-4">
          <Calendar className="w-8 h-8 text-gray-300" />
        </div>
        <p className="text-sm text-muted-foreground font-semibold">{t("noRecentActivity")}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {activities.map((activity) => (
        <div
          key={activity.id}
          className="flex items-center justify-between py-4 px-5 bg-muted rounded-design-control border border-border hover:bg-accent transition-colors"
        >
          <div className="flex items-center gap-4">
            <div
              className={`w-10 h-10 rounded-design-control flex items-center justify-center ${activity.type === "success"
                ? "bg-success-soft text-success"
                : activity.type === "warning"
                  ? "bg-warning-soft text-warning"
                  : "bg-information-soft text-information"
                }`}
            >
              <span className="text-lg font-bold">
                {activity.type === "success" ? "✓" : activity.type === "warning" ? "⚠" : "ℹ"}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-sm font-semibold text-foreground">{activity.text}</span>
              {activity.scheduled_start && (
                <p className="text-xs text-muted-foreground mt-1">
                  {t("scheduledActivityTime", { dateTime: new Date(activity.scheduled_start).toLocaleString(locale, { ...dateOptions, ...timeOptions }) })}
                </p>
              )}
            </div>
          </div>
          <time dateTime={activity.time} className="ml-3 shrink-0 text-right text-xs text-muted-foreground font-bold tabular-nums">
            {new Date(activity.time).toLocaleDateString(locale, dateOptions)}
            <span className="block mt-1">{t("activityTime", { time: new Date(activity.time).toLocaleTimeString(locale, timeOptions) })}</span>
          </time>
        </div>
      ))}
    </div>
  );
}
