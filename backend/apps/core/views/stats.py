from calendar import monthrange
from datetime import date, timedelta

from django.db.models import Case, Count, DateTimeField, F, Q, Sum, When
from django.db.models.functions import Coalesce
from django.db.models.functions import TruncMonth
from django.utils import timezone

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.models import Invoice
from apps.billing.payment_status import payment_totals
from apps.core.models import Student, StudentProspect, Teacher
from apps.students.dashboard_history import studio_lifetime_totals
from apps.students.contract_dates import LOCAL_TZ
from apps.core.tenancy import studio_for_request
from apps.lessons.models import Lesson


def recent_lesson_activity(qs):
    """Collapse planned occurrences by series, retaining distinct lesson outcomes."""
    seen = set()
    result = []
    for lesson in qs.iterator(chunk_size=100):
        series_id = None
        if lesson.status == "scheduled":
            if lesson.recurring_pattern_id:
                series_id = ("pattern", lesson.recurring_pattern_id)
            elif getattr(lesson, "icloud_occurrence", None):
                series_id = ("icloud", lesson.icloud_occurrence.series_id)
        key = series_id or ("lesson", lesson.pk)
        if key in seen:
            continue
        seen.add(key)
        other_party = (lesson.student.user.get_full_name() if lesson.student_id
                       else lesson.band.name if lesson.band_id else lesson.guest_name or "Unbekannt")
        labels = {
            "scheduled": ("Unterricht geplant", "info"),
            "completed": ("Unterricht abgeschlossen", "success"),
            "cancelled": ("Unterricht abgesagt", "warning"),
            "no_show": ("Nicht erschienen", "warning"),
        }
        label, icon = labels[lesson.status]
        if series_id:
            label = "Serientermine geplant"
        result.append({
            "id": str(lesson.pk),
            "text": f"{label}: {other_party}",
            "time": lesson.activity_time,
            "type": icon,
            "scheduled_start": None if series_id else lesson.scheduled_start,
        })
        if len(result) == 5:
            break
    return result


class DashboardStatsView(APIView):
    """
    API View to return aggregated dashboard statistics
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):  # noqa: C901
        user = request.user
        today = timezone.now()
        start_of_month = today.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        # Initialize stats structure
        stats = {"overview": {}, "recent_activity": []}

        # ADMIN VIEW
        if user.role == "admin":
            studio = studio_for_request(request)

            if not studio:
                total_students = 0
                student_growth = 0
                lessons_this_week = 0
                revenue_month = 0.0
                active_teachers = 0
                unpaid_invoices = 0.0
                payment_summary = {"pending": 0, "paid": 0, "overdue": 0}
                avg_attendance = "100%"
            else:
                # 1. Total Students — all active students for admins in their studio
                total_students = Student.objects.filter(studio=studio, is_active=True, user__role="student").count()
                # New tuition relationships, not new software records or amendments.
                local_day = timezone.localtime(today, LOCAL_TZ).date()
                student_growth = Student.objects.filter(
                    studio=studio, user__role="student",
                    teaching_contract__contract_start_date__range=(local_day.replace(day=1), local_day),
                ).count()

                # 2. Scheduled Lessons (This Week)
                week_start = today - timedelta(days=today.weekday())
                week_end = week_start + timedelta(days=7)
                lessons_this_week = Lesson.objects.filter(
                    studio=studio, scheduled_start__range=[week_start, week_end], status="scheduled"
                ).count()

                # 3. Revenue (Month) - Sum of total_amount from paid invoices issued this month in their studio
                revenue_month = (
                    Invoice.objects.filter(
                        studio=studio, status="paid", issue_date__gte=start_of_month.date()
                    ).exclude(block_bill__test_only=True).filter(monthly_test=False).aggregate(total=Sum("total_amount"))["total"]
                    or 0
                )

                # 4. Active Teachers
                active_teachers = Teacher.objects.filter(studio=studio, is_active=True).count()

                # 5. Invoice payment amounts independent of email state
                payment_summary = payment_totals(
                    Invoice.objects.filter(studio=studio).exclude(block_bill__test_only=True)
                    .only("status", "amount_paid", "total_amount", "due_date", "issue_date")
                )
                unpaid_invoices = float(payment_summary["pending"] + payment_summary["overdue"])

                # 6. Average Attendance
                completed_c = Lesson.objects.filter(studio=studio, status="completed").count()
                cancelled_c = Lesson.objects.filter(studio=studio, status="cancelled").count()
                noshow_c = Lesson.objects.filter(studio=studio, status="no_show").count()
                total_past = completed_c + cancelled_c + noshow_c
                rate_val = int(completed_c / total_past * 100) if total_past > 0 else 100
                avg_attendance = f"{rate_val}%"

            lifetime = studio_lifetime_totals(studio, today) if studio else {"students": 0, "lessons": 0}
            prospects = StudentProspect.objects.filter(studio=studio, studio__owner=user) if studio else StudentProspect.objects.none()
            new_enquiries = prospects.filter(status="inquiry").count()
            trial_students = prospects.filter(status="trial").count()

            stats["overview"] = {
                "total_students": {
                    "value": total_students,
                    "trend": f"{'+' if student_growth >= 0 else ''}{student_growth} new this month",
                    "positive": student_growth > 0,
                },
                "lifetime_students": {"value": lifetime["students"]},
                "lifetime_lessons": {"value": lifetime["lessons"]},
                "weekly_lessons": {
                    "value": lessons_this_week,
                    "trend": "Scheduled",
                    "positive": True,
                },
                "monthly_revenue": {
                    "value": float(revenue_month),
                    "trend": "This month",
                    "positive": True,
                },
                "active_teachers": {"value": active_teachers, "trend": "Active", "positive": True},
                "unpaid_invoices": {
                    "value": unpaid_invoices,
                    "trend": "Open invoices",
                    "positive": False,
                },
                "invoice_pending": {"value": float(payment_summary["pending"])},
                "invoice_paid": {"value": float(payment_summary["paid"])},
                "invoice_overdue": {"value": float(payment_summary["overdue"])},
                "avg_attendance": {
                    "value": avg_attendance,
                    "trend": "Last 30 days",
                    "positive": True,
                },
                "trial_students": {"value": trial_students},
                "new_enquiries": {
                    "value": new_enquiries,
                    "trend": "Needs action",
                    "positive": True,
                },
            }

        # TEACHER VIEW
        elif user.role == "teacher" and hasattr(user, "teacher_profile"):
            teacher = user.teacher_profile

            # 1. My Students
            my_students = Student.objects.filter(primary_teacher=teacher, is_active=True).count()

            # 2. Today's Schedule
            today_start = today.replace(hour=0, minute=0, second=0)
            today_end = today_start + timedelta(days=1)
            lessons_today = Lesson.objects.filter(
                teacher=teacher, scheduled_start__range=[today_start, today_end], status="scheduled"
            ).count()

            # 3. Hours Taught (Month)
            lessons_month = Lesson.objects.filter(
                teacher=teacher, scheduled_start__gte=start_of_month, status="completed"
            )
            # Calculate duration in hours roughly
            hours_taught = 0
            for lesson in lessons_month:
                duration = (lesson.scheduled_end - lesson.scheduled_start).total_seconds() / 3600
                hours_taught += duration

            stats["overview"] = {
                "my_students": {"value": my_students, "label": "Active Students"},
                "lessons_today": {"value": lessons_today, "label": "Remaining Today"},
                "hours_taught": {"value": round(hours_taught, 1), "label": "Hours (This Month)"},
            }

        # STUDENT VIEW
        elif user.role == "student" and hasattr(user, "student_profile"):
            student = user.student_profile

            # 1. Next Lesson
            next_lesson_obj = (
                Lesson.objects.filter(
                    student=student, scheduled_start__gte=today, status="scheduled"
                )
                .order_by("scheduled_start")
                .first()
            )

            next_lesson_val = "None"
            next_lesson_label = ""
            if next_lesson_obj:
                next_lesson_val = next_lesson_obj.scheduled_start.strftime("%a, %b %d")
                next_lesson_label = next_lesson_obj.scheduled_start.strftime("%I:%M %p")

            # 2. Balance Due
            balance_due = 0.0
            if student.bands.exists():
                unpaid_qs = Invoice.objects.filter(
                    band__in=student.bands.all(), status__in=["sent", "overdue", "partial"]
                )
                unpaid_val = sum(inv.balance_due for inv in unpaid_qs)
                balance_due = float(unpaid_val)

            # 3. Practice Goal (Estimate from active practice-related goals)
            practice_val = "0/7"
            practice_label = "days this week"
            try:
                week_start = timezone.now() - timedelta(days=timezone.now().weekday())
                week_start = week_start.replace(hour=0, minute=0, second=0, microsecond=0)

                # Check for practice-related goals
                practice_goal_obj = student.goals.filter(
                    title__icontains="Practice", status="active", legacy=True, is_private=False,
                ).first()

                if practice_goal_obj and practice_goal_obj.progress_percentage is not None:
                    # Estimate days practiced from progress percentage
                    days_practiced = int((practice_goal_obj.progress_percentage / 100) * 7)
                    practice_val = f"{days_practiced}/7"
                    practice_label = "days this week (est.)"
            except Exception:
                pass

            stats["overview"] = {
                "next_lesson": {
                    "value": next_lesson_val,
                    "label": next_lesson_label,
                    "id": "next_lesson",
                },
                "practice_goal": {
                    "value": practice_val,
                    "label": practice_label,
                    "id": "practice_goal",
                },
                "balance_due": {
                    "value": f"${balance_due:,.2f}",
                    "label": "All paid up!" if balance_due <= 0 else "Pending payment",
                    "id": "balance_due",
                },
            }

        # Recent activity: scheduling a series is one action, not one per occurrence.
        # HA evidence refreshes updated_at, so use creation/finalization timestamps
        # where available rather than treating every tracker poll as an activity.
        qs = Lesson.objects.select_related(
            "student__user", "teacher__user", "band", "icloud_occurrence"
        ).filter(status__in=["completed", "cancelled", "scheduled", "no_show"]).annotate(
            activity_time=Case(
                When(status="scheduled", then=F("created_at")),
                When(status__in=["completed", "no_show"],
                     then=Coalesce("ha_finalized_at", "updated_at")),
                When(status="cancelled", then=Coalesce("cancelled_at", "updated_at")),
                default=F("updated_at"), output_field=DateTimeField(),
            )
        ).order_by("-activity_time", "-id")

        if user.role == "admin":
            studio = studio_for_request(request)
            qs = qs.filter(studio=studio) if studio else qs.none()
        elif user.role == "teacher" and hasattr(user, "teacher_profile"):
            qs = qs.filter(teacher=user.teacher_profile)
        elif user.role == "student" and hasattr(user, "student_profile"):
            qs = qs.filter(student=user.student_profile)
        else:
            qs = qs.none()

        stats["recent_activity"] = recent_lesson_activity(qs)

        return Response(stats)


class DashboardAnalyticsView(APIView):
    """
    API View to return aggregated dashboard charts data (Revenue, Student Growth, Attendance)
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        # Only admins can see full studio analytics
        if user.role != "admin":
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        studio = studio_for_request(request)

        if not studio:
            return Response(
                {
                    "revenue_trend": [],
                    "student_growth": [],
                    "attendance": [],
                }
            )

        today = timezone.now()
        six_months_ago = today - timedelta(days=180)

        # 1. Revenue Trend (Last 6 Months)
        # Assuming paid invoices confirm revenue
        revenue_trend = []

        # We'll use TruncMonth to aggregate by month
        revenue_qs = (
            Invoice.objects.filter(
                studio=studio,
                status="paid", created_at__gte=six_months_ago
            )
            .exclude(block_bill__test_only=True).filter(monthly_test=False)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(total_revenue=Sum("total_amount"))
            .order_by("month")
        )

        # Convert to list with month names
        # We want to ensure all 6 months are present even if 0 revenue, but for simplicity
        # let's just map what we have and the frontend can fill gaps or we handle gaps here.
        # Handling gaps here is better for charts.

        revenue_map = {
            item["month"].strftime("%Y-%m"): item["total_revenue"] for item in revenue_qs
        }

        for i in range(5, -1, -1):
            revenue_month = today - timedelta(days=i * 30)  # Approx
            key = revenue_month.strftime("%Y-%m")
            month_label = revenue_month.strftime("%b")

            revenue_trend.append({"month": month_label, "revenue": float(revenue_map.get(key, 0))})

        # 2. Active pupil stock at the end of each past month, today for
        # the current month. Contract dates take precedence over enrollment.
        # Former pupils with known end dates contribute to their historical
        # months; inactive records without end dates cannot be reconstructed.
        student_growth = []
        today_date = timezone.localtime(today, LOCAL_TZ).date()
        current_month_index = today_date.year * 12 + today_date.month - 1
        pupils = Student.objects.filter(studio=studio, user__role="student")
        for offset in range(5, -1, -1):
            index = current_month_index - offset
            year, month = index // 12, index % 12 + 1
            cutoff = min(today_date, date(year, month, monthrange(year, month)[1]))
            started = Q(teaching_contract__contract_start_date__lte=cutoff) | Q(
                teaching_contract__isnull=True, enrollment_date__lte=cutoff)
            active = Q(is_active=True, contract_end_date__isnull=True) | Q(contract_end_date__gte=cutoff)
            if offset == 0:
                active = Q(is_active=True) & (Q(contract_end_date__isnull=True) | Q(contract_end_date__gte=cutoff))
            student_growth.append({
                "month": date(year, month, 1).strftime("%b"),
                "students": pupils.filter(started, active).count(),
            })

        # 3. Lesson Attendance (This Month Breakdown)
        start_of_month = today.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        attendance_qs = (
            Lesson.objects.filter(
                studio=studio,
                scheduled_start__gte=start_of_month,
                scheduled_start__lte=today,  # Up to now
            )
            .values("status")
            .annotate(count=Count("id"))
        )

        # We need to map standard statuses to chart categories: Attended, Excused (Cancelled), No-show
        # Assuming model has: 'scheduled', 'completed' (Attended), 'cancelled', 'no_show' (if exists), 'missed'

        status_map = {item["status"]: item["count"] for item in attendance_qs}

        attendance_data = [
            {"name": "Attended", "value": status_map.get("completed", 0)},
            {"name": "Canceled", "value": status_map.get("cancelled", 0)},
            {"name": "No-show", "value": status_map.get("no_show", 0)},
            {"name": "Scheduled", "value": status_map.get("scheduled", 0)},
        ]

        return Response(
            {
                "revenue_trend": revenue_trend,
                "student_growth": student_growth,
                "attendance": attendance_data,
            }
        )
