"use client";

import GestureInfo from '@/components/ui/gesture-info'

import { useTranslations, useLocale } from 'next-intl'
import { useState, useEffect, useCallback, useRef, useLayoutEffect } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";
import { useUser } from "@/contexts/UserContext";
import {
  useLessons,
  useStudents,
  useTeachers,
  useBands,
  useStudios,
} from "@/hooks/useDashboardData";
import api from "@/services/api";
import { requestICloudSync } from "@/services/icloudSync";
import { allDayRange, allDayOn, weekAllDayStrips } from "@/lib/externalCalendarDays.mjs";
import LessonDeleteDialog, { type LessonDeleteScope, type LessonDeleteTarget, type LessonCancellationKind } from "@/components/LessonDeleteDialog";
import LessonBookingDialog, { type LessonBookingData } from "@/components/LessonBookingDialog";
import { toast } from "react-hot-toast";
import {
  format,
  addDays,
  startOfWeek,
  addMinutes,
  setHours,
  setMinutes,
  parseISO,
  isSameDay,
  getHours,
  getMinutes,
  startOfMonth,
  endOfMonth,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  addMonths,
} from "date-fns";
import {
  Printer,
  Plus,
  Link,
  X,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Info,
  RefreshCw,
  Loader2,
  Globe,
  Trash2,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogContent, DialogFooter } from "@/components/ui/dialog";

interface ExternalFeed {
  id: string;
  name: string;
  url: string;
  color: string;
  is_enabled: boolean;
  last_synced_at: string | null;
  last_error: string;
  event_count: number;
}

interface ExternalEvent {
  id: string;
  feed: string;
  feed_name: string;
  feed_color: string;
  title: string;
  description: string;
  location: string;
  start_dt: string;
  end_dt: string;
}

// One hour always occupies exactly 84px in the weekly timetable.
// The labels and appointment offsets must use this same scale.
const WEEK_HOUR_HEIGHT = 84;
const WEEK_CHROME_COLOR = "var(--design-calendar-chrome, #e2e8f0)";
const participantNames = (lesson:any) => (lesson.group_participants||[]).map((p:{first_name?:string;name:string})=>p.first_name||p.name).filter(Boolean).join(", ");

type FamilyMember = {id:string;name:string}
type FamilyParticipant = FamilyMember & {first_name:string;instrument:string;status:string}
type FamilyAppointment = {id:string;scheduled_start:string;scheduled_end:string;duration_minutes:number;student_name:string;student_instrument:string;member_ids:string[];family_participants:FamilyParticipant[];group_participants:FamilyParticipant[];teacher_name:string;lesson_type:string;status:string;cancellation_kind:string;is_online:boolean;online_meeting_url:string}
type FamilyCalendar = {members:FamilyMember[];lessons:FamilyAppointment[]}
function useFamilyCalendar(enabled:boolean, start_date:string, end_date:string, userId:string){
  const [data,setData]=useState<FamilyCalendar>({members:[],lessons:[]})
  const [loading,setLoading]=useState(enabled)
  const [error,setError]=useState(false)
  const [revision,setRevision]=useState(0)
  useEffect(()=>{
    if(!enabled)return
    const controller=new AbortController()
    async function load(){
      try{
        const {data:result}=await api.get<FamilyCalendar>('/lessons/family-calendar/',{params:{start_date,end_date},signal:controller.signal})
        if(!controller.signal.aborted){setData(result);setError(false)}
      }catch{if(!controller.signal.aborted){setData({members:[],lessons:[]});setError(true)}}
      finally{if(!controller.signal.aborted)setLoading(false)}
    }
    setLoading(true);setError(false);setData({members:[],lessons:[]});void load()
    const timer=window.setInterval(()=>{if(!document.hidden)void load()},120000)
    return()=>{controller.abort();window.clearInterval(timer)}
  },[enabled,start_date,end_date,userId,revision])
  return {...data,loading,error,refetch:()=>setRevision(v=>v+1)}
}

// Keep simultaneous independent appointments visible in the weekly grid.
function familyLanes(rows:FamilyAppointment[]){
  const result=new Map<string,{lane:number;count:number}>()
  let cluster:FamilyAppointment[]=[],end=0
  function place(){
    const ends:number[]=[]
    const lanes=new Map<string,number>()
    for(const row of cluster){
      const start=Date.parse(row.scheduled_start)
      let lane=ends.findIndex(t=>t<=start)
      if(lane<0)lane=ends.length
      ends[lane]=Date.parse(row.scheduled_end);lanes.set(row.id,lane)
    }
    for(const row of cluster)result.set(row.id,{lane:lanes.get(row.id)!,count:ends.length})
    cluster=[]
  }
  for(const row of [...rows].sort((a,b)=>Date.parse(a.scheduled_start)-Date.parse(b.scheduled_start))){
    const start=Date.parse(row.scheduled_start)
    if(cluster.length&&start>=end)place()
    if(!cluster.length)end=0
    cluster.push(row);end=Math.max(end,Date.parse(row.scheduled_end))
  }
  place()
  return result
}

export default function ScheduleWorkspace({family=false}:{family?:boolean}) {
  const tr = useTranslations('Schedule')
  const groupT=useTranslations('TeachingGroups')
  const actionsT = useTranslations('LessonActions')
  const common = useTranslations('Common')
  const locale = useLocale()
  const { currentUser } = useUser();
  const familyMode = family || currentUser?.role === "parent";
  const familyT=useTranslations('FamilyAccess')
  const [selectedAppointment,setSelectedAppointment]=useState<FamilyAppointment|null>(null)
  const hasIcloudCalendar = !familyMode && currentUser?.role === "admin" && Boolean(currentUser?.preferences?.technical?.icloud_calendar_url);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => {
      const next = new Date();
      setNow(previous => previous && Math.floor(previous.getTime() / 60000) === Math.floor(next.getTime() / 60000) ? previous : next);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const [viewMode, setViewMode] = useState<"week" | "month">("week");
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const nowLineRef = useRef<HTMLDivElement>(null);
  const followTimeRef = useRef(true);
  const lastAutoScrollTopRef = useRef<number | null>(null);
  const swipeStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const swipeDirection = useRef<-1 | 1 | null>(null);

  // Animate only completed touch swipes, never every touch-move or data refresh.
  useLayoutEffect(() => {
    const direction = swipeDirection.current;
    swipeDirection.current = null;
    const surface = calendarScrollRef.current;
    if (direction === null || !surface || typeof surface.animate !== "function"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const animation = surface.animate(
      [
        { transform: `translate3d(${direction * 24}px, 0, 0)`, opacity: 0.94 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      { duration: 170, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" },
    );
    return () => animation.cancel();
  }, [currentDate, viewMode]);
  const [colorMode, setColorMode] = useState<"status" | "student" | "instrument">("status");
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);
  const [use24Hour, setUse24Hour] = useState(locale === "de");
  const [bookingLoading, setBookingLoading] = useState(false);
  const [deletingLessonId, setDeletingLessonId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LessonDeleteTarget | null>(null);
  const [icloudBusy, setIcloudBusy] = useState(false);
  const noticeT = useTranslations('ICloudNotices');
  const [icloudIssues, setIcloudIssues] = useState<{ id: string; title: string; error: string; notice_key: string }[]>([]);
  const [deletingNotice, setDeletingNotice] = useState<string | null>(null);
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);

  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const monthDays = eachDayOfInterval({
    start: startOfWeek(monthStart, { weekStartsOn: 1 }),
    end: endOfWeek(monthEnd, { weekStartsOn: 1 }),
  });
  const monthWeekCount = monthDays.length / 7;

  const queryStartDate = viewMode === "week"
    ? format(weekStart, "yyyy-MM-dd")
    : format(startOfWeek(monthStart, { weekStartsOn: 1 }), "yyyy-MM-dd");

  const queryEndDate = viewMode === "week"
    ? format(addDays(weekStart, 7), "yyyy-MM-dd")
    : format(addDays(endOfWeek(monthEnd, { weekStartsOn: 1 }), 1), "yyyy-MM-dd");

  const {
    lessons: ordinaryLessons,
    loading: ordinaryLoading,
    refetch: ordinaryRefetch,
  } = useLessons({
    start_date: queryStartDate,
    end_date: queryEndDate,
  }, !familyMode);
  const familyData=useFamilyCalendar(familyMode,queryStartDate,queryEndDate,currentUser?.id??'');
  useEffect(()=>{
    if(familyMode&&selectedAppointment&&!familyData.loading&&!familyData.lessons.some(row=>row.id===selectedAppointment.id))setSelectedAppointment(null);
  },[familyMode,selectedAppointment,familyData.loading,familyData.lessons]);
  const lessons=familyMode?familyData.lessons:ordinaryLessons;
  const lessonsLoading=familyMode?familyData.loading:ordinaryLoading;
  const refetchLessons=familyMode?familyData.refetch:ordinaryRefetch;
  const lanes=familyMode?familyLanes(lessons):new Map<string,{lane:number;count:number}>();
  const { students } = useStudents(undefined,!familyMode);
  const { teachers } = useTeachers(undefined,!familyMode);
  const { bands } = useBands(undefined,!familyMode);
  const { studios } = useStudios(undefined,!familyMode);
  // MUSart calendar hours: 13:00 to 22:00; do not alter studio settings.
  const businessStart = familyMode ? Math.min(13,...lessons.map(row=>getHours(parseISO(row.scheduled_start)))) : 13;
  const businessEnd = familyMode ? Math.max(22,...lessons.map(row=>{
    const start=parseISO(row.scheduled_start),end=parseISO(row.scheduled_end);
    return isSameDay(start,end)?getHours(end)+(getMinutes(end)>0?1:0):24;
  })) : 22;
  const nowHour = now ? getHours(now) : -1;
  const nowOffset = now ? getMinutes(now) / 60 * WEEK_HOUR_HEIGHT : 0;
  const showNowLine = now !== null && viewMode === "week"
    && isSameDay(startOfWeek(now, { weekStartsOn: 1 }), weekStart)
    && nowHour >= businessStart && nowHour < businessEnd;
  const nowLabel = now ? format(now, "HH:mm") : "";

  // Returning to the current period or changing view starts a fresh follow session.
  useLayoutEffect(() => {
    followTimeRef.current = true;
    lastAutoScrollTopRef.current = null;
  }, [viewMode, queryStartDate]);

  // Follow the actual rendered line, accounting for the sticky weekday header
  // and the available viewport height. Never scroll the surrounding dashboard.
  useLayoutEffect(() => {
    if (!showNowLine || lessonsLoading) return;
    const surface = calendarScrollRef.current;
    const line = nowLineRef.current;
    if (!surface || !line) return;

    const follow = () => {
      if (!followTimeRef.current) return;
      const headerHeight = surface.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const linePosition = line.getBoundingClientRect().top
        - surface.getBoundingClientRect().top + surface.scrollTop;
      const visibleHoursHeight = Math.max(0, surface.clientHeight - headerHeight);
      const target = Math.max(0, Math.min(
        linePosition - headerHeight - visibleHoursHeight / 2,
        surface.scrollHeight - surface.clientHeight,
      ));

      // The line advances just 1.4px per minute; direct updates avoid repeated
      // smooth-scroll animations and do not interfere with horizontal swipes.
      if (Math.abs(surface.scrollTop - target) >= 0.5) surface.scrollTop = target;
      lastAutoScrollTopRef.current = surface.scrollTop;
    };

    follow();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(follow);
    observer.observe(surface);
    return () => observer.disconnect();
  }, [showNowLine, nowLabel, currentDate, viewMode, lessonsLoading]);

  const handleCalendarScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (!showNowLine || event.target !== event.currentTarget) return;
    const expected = lastAutoScrollTopRef.current;
    if (expected !== null && Math.abs(event.currentTarget.scrollTop - expected) <= 1) return;
    // Manual scrolling pauses following until Today or a new period is selected.
    followTimeRef.current = false;
  };

  const goToToday = () => {
    followTimeRef.current = true;
    lastAutoScrollTopRef.current = null;
    setCurrentDate(new Date());
  };

  // Resolve the teacher by name rather than relying on a fixed database ID.
  const preferredTeacherId = teachers.find((teacher: any) =>
    [teacher.first_name, teacher.last_name].filter(Boolean)
      .join(" ").trim().toLocaleLowerCase("de-DE") === "peter sartori"
  )?.id || (currentUser?.role === "teacher"
    ? currentUser?.teacher_profile?.id || "" : "");

  const isOvernight = businessEnd < businessStart;
  const [bookingDefaults, setBookingDefaults] = useState({
    time: `${businessStart.toString().padStart(2, "0")}:00`,
  });

  // ── External Calendars state ──────────────────────────────────────────────
  const [externalFeeds, setExternalFeeds] = useState<ExternalFeed[]>([]);
  const [externalEvents, setExternalEvents] = useState<ExternalEvent[]>([]);
  const [feedsLoading, setFeedsLoading] = useState(false);
  const [showExternalPanel, setShowExternalPanel] = useState(false);
  const [newFeedName, setNewFeedName] = useState("");
  const [newFeedUrl, setNewFeedUrl] = useState("");
  const [newFeedColor, setNewFeedColor] = useState("#6366f1");
  const [addingFeed, setAddingFeed] = useState(false);
  const [refreshingFeedId, setRefreshingFeedId] = useState<string | null>(null);

  const fetchExternalFeeds = useCallback(async () => {
    if(familyMode)return;
    try {
      setFeedsLoading(true);
      const resp = await api.get("/lessons/external-feeds/");
      const data = resp.data?.results ?? resp.data;
      setExternalFeeds(Array.isArray(data) ? data : []);
    } catch (e) {
      // silently ignore if unauthenticated
    } finally {
      setFeedsLoading(false);
    }
  }, [familyMode]);

  const fetchExternalEvents = useCallback(async () => {
    if(familyMode)return;
    try {
      const resp = await api.get("/lessons/external-events/", {
        params: {
          start: new Date(queryStartDate).toISOString(),
          end: new Date(queryEndDate).toISOString(),
        },
      });
      const data = resp.data?.results ?? resp.data;
      setExternalEvents(Array.isArray(data) ? data : []);
    } catch (e) {
      // silently ignore
    }
  }, [queryStartDate, queryEndDate, familyMode]);

  useEffect(() => {
    fetchExternalFeeds();
  }, [fetchExternalFeeds]);

  useEffect(() => {
    fetchExternalEvents();
  }, [fetchExternalEvents]);

  const handleAddFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFeedUrl.trim()) { toast.error(tr('messagePleaseEnterAFeedURL')); return; }
    if (!newFeedName.trim()) { toast.error(tr('messagePleaseEnterAName')); return; }
    setAddingFeed(true);
    try {
      await api.post("/lessons/external-feeds/", {
        name: newFeedName,
        url: newFeedUrl,
        color: newFeedColor,
      });
      toast.success(tr('messageCalendarAddedAndSynced'));
      setNewFeedName("");
      setNewFeedUrl("");
      setNewFeedColor("#6366f1");
      await fetchExternalFeeds();
      await fetchExternalEvents();
    } catch (err: any) {
      const detail = err?.response?.data?.url?.[0] || err?.response?.data?.detail || tr('messageFailedToAddCalendar');
      toast.error(typeof detail === "string" ? detail : tr("messageFailedToAddCalendar"));
    } finally {
      setAddingFeed(false);
    }
  };

  const handleRefreshFeed = async (feedId: string) => {
    setRefreshingFeedId(feedId);
    try {
      const resp = await api.post(`/lessons/external-feeds/${feedId}/refresh/`);
      toast.success(tr("syncedEvents", {count: resp.data.events_synced}));
      await fetchExternalFeeds();
      await fetchExternalEvents();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || tr('messageRefreshFailed'));
    } finally {
      setRefreshingFeedId(null);
    }
  };

  const handleToggleFeed = async (feed: ExternalFeed) => {
    try {
      await api.patch(`/lessons/external-feeds/${feed.id}/`, { is_enabled: !feed.is_enabled });
      await fetchExternalFeeds();
      await fetchExternalEvents();
    } catch { toast.error(tr('messageCouldNotUpdateCalendar')); }
  };

  const handleDeleteFeed = async (feedId: string) => {
    try {
      await api.delete(`/lessons/external-feeds/${feedId}/`);
      toast.success(tr('messageCalendarRemoved'));
      await fetchExternalFeeds();
      await fetchExternalEvents();
    } catch { toast.error(tr('messageCouldNotRemoveCalendar')); }
  };

  // Get external events for a given day + hour slot
  const getExternalEventsForSlot = (dayIdx: number, hour: number) => {
    let targetDate = weekDays[dayIdx];
    if (isOvernight && hour <= businessEnd) targetDate = addDays(targetDate, 1);
    return externalEvents.filter((evt) => {
      const start = parseISO(evt.start_dt);
      return !allDayRange(evt) && isSameDay(start, targetDate) && getHours(start) === hour;
    });
  };

  const getExternalEventsForDay = (targetDate: Date) =>
    externalEvents.filter((evt) => !allDayRange(evt) && isSameDay(parseISO(evt.start_dt), targetDate));

  const allDayStrips = weekAllDayStrips(externalEvents, format(weekStart, "yyyy-MM-dd"));
  const getAllDayEventsForDay = (day: Date) => externalEvents.filter(evt => allDayOn(evt, format(day, "yyyy-MM-dd")));

  // Check if a lesson conflicts with any enabled external event
  const hasExternalConflict = (lesson: any) => {
    const lStart = parseISO(lesson.scheduled_start).getTime();
    const lEnd = parseISO(lesson.scheduled_end).getTime();
    return externalEvents.some((evt) => {
      const eStart = parseISO(evt.start_dt).getTime();
      const eEnd = parseISO(evt.end_dt).getTime();
      return !allDayRange(evt) && eStart < lEnd && eEnd > lStart;
    });
  };

  const [newBooking, setNewBooking] = useState<LessonBookingData>({
    student: "",
    teacher: preferredTeacherId,
    band: "",
    room: "",
    date: "",
    time: bookingDefaults.time,
    duration: 60,
    lesson_type: "private",
    is_online: false,
    online_meeting_url: "",
    status: "scheduled",
    cancellation_reason: "",
    cancellation_kind: "",
    summary: "",
    guest_name: "",
    guest_address: "",
    recurrence: "none",
    recurrence_until: "",
  });

  const [bookingMode, setBookingMode] = useState<"individual" | "band" | "event" | "special">("individual");
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const resetBooking = () => {
    setNewBooking({
      student: "",
      teacher: preferredTeacherId,
      band: "",
      room: "",
      date: "",
      time: bookingDefaults.time,
      duration: 60,
      lesson_type: "private",
      is_online: false,
      online_meeting_url: "",
      status: "scheduled",
      cancellation_reason: "",
      cancellation_kind: "",
      summary: "",
      guest_name: "",
      guest_address: "",
      recurrence: "none",
      recurrence_until: "",
    });
    setEditingLessonId(null);
  };

  const handleOpenEditModal = (lesson: any) => {
    if(familyMode){setSelectedAppointment(lesson);return;}
    const start = parseISO(lesson.scheduled_start);
    setNewBooking({
      student: lesson.student || "",
      teacher: lesson.teacher || "",
      band: lesson.band || "",
      group_source: lesson.teaching_group ? "group" : "family",
      group_id: lesson.teaching_group || lesson.teaching_family || "",
      group_name: lesson.group_name_snapshot || "",
      group_ha_zone: lesson.group_ha_zone || "",
      participant_ids: (lesson.group_participants || []).map((p:any)=>p.id),
      participant_names: lesson.group_participants || [],
      participant_statuses: Object.fromEntries((lesson.group_participants || []).map((p:any)=>[p.id,p.status])),
      room: lesson.room || (lesson.is_online ? "external" : ""),
      date: format(start, "yyyy-MM-dd"),
      time: format(start, "HH:mm"),
      duration: lesson.duration_minutes,
      lesson_type: lesson.lesson_type,
      is_online: lesson.is_online,
      online_meeting_url: lesson.online_meeting_url || "",
      status: lesson.status || "scheduled",
      cancellation_reason: lesson.cancellation_reason || "",
      cancellation_kind: lesson.cancellation_kind || "",
      summary: lesson.summary || "",
      guest_name: lesson.guest_name || "",
      guest_address: lesson.guest_address || "",
      recurrence: "none",
      recurrence_until: "",
    });
    setEditingLessonId(lesson.id);

    if (lesson.guest_name) setBookingMode("special");
    else if (lesson.band || lesson.teaching_family || lesson.teaching_group) setBookingMode("band");
    else if (lesson.lesson_type === "workshop" || lesson.lesson_type === "recital")
      setBookingMode("event");
    else setBookingMode("individual");

    setShowBookingModal(true);
  };

  // Time slots generation
  const timeSlots = (() => {
    if (!isOvernight) {
      // Each row represents one full hour. Last row 21:00–22:00.
      return Array.from({ length: businessEnd - businessStart }, (_, i) => i + businessStart);
    } else {
      // Example: Start 16, End 2 -> [16...23, 0...2]
      const pmSlots = Array.from({ length: 24 - businessStart }, (_, i) => i + businessStart);
      const amSlots = Array.from({ length: businessEnd + 1 }, (_, i) => i);
      return [...pmSlots, ...amSlots];
    }
  })();

  // Color Helpers
  const getColorForString = (str: string) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return {
      bg: `color-mix(in srgb, hsl(${hue}, 85%, 55%) 13%, hsl(var(--card)))`,
      border: `hsl(${hue}, 80%, 45%)`,
      text: "hsl(var(--card-foreground))",
      textDark: "hsl(var(--card-foreground))",
      textLight: "hsl(var(--muted-foreground))",
    };
  };

  const getLessonColorStyles = (lesson: any) => {
    if (colorMode === "status" || lesson.status === "scheduled" || lesson.status === "cancelled" || lesson.status === "completed" || lesson.status === "in_progress" || lesson.status === "no_show") return {};

    let textToHash = "";
    if (colorMode === "student") {
      textToHash = lesson.student_name || lesson.band_name || "Unknown";
    } else if (colorMode === "instrument") {
      textToHash = lesson.student_instrument || "Unknown";
    }

    const { bg, border, text, textDark, textLight } = getColorForString(textToHash);
    return {
      backgroundColor: bg,
      borderColor: border,
      '--dynamic-text-dark': textDark,
      '--dynamic-text': text,
      '--dynamic-text-light': textLight,
    } as React.CSSProperties;
  };

  // Helpers
  const formatGridHour = (hour: number) => {
    const date = new Date();
    date.setHours(hour, 0);
    return use24Hour ? format(date, "HH:mm") : format(date, "h a");
  };

  const changePeriod = (direction: -1 | 1) => {
    setCurrentDate(previous => viewMode === "week"
      ? addDays(previous, direction * 7)
      : addMonths(previous, direction));
  };
  const previousPeriod = () => changePeriod(-1);
  const nextPeriod = () => changePeriod(1);

  const handleCalendarTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    swipeStart.current = null;
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    // Preserve native browser back/forward gestures at the screen edges.
    if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) return;
    swipeStart.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
  };

  const handleCalendarTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current;
    if (!start) return;
    if (event.touches.length !== 1 || event.touches[0].identifier !== start.id) {
      swipeStart.current = null;
      return;
    }
    const dx = Math.abs(event.touches[0].clientX - start.x);
    const dy = Math.abs(event.touches[0].clientY - start.y);
    // A vertical or diagonal scroll must never navigate to another period.
    if (dy > 12 && dy >= dx) swipeStart.current = null;
  };

  const handleCalendarTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || event.touches.length !== 0) return;
    const touch = Array.from(event.changedTouches).find(item => item.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(dy) * 1.75) return;
    const direction = dx < 0 ? 1 : -1;
    swipeDirection.current = direction;
    changePeriod(direction);
  };

  const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const shortTimeZone = new Date().toLocaleTimeString('en-us', { timeZoneName: 'short' }).split(' ')[2] || localTimeZone;

  const getLessonsForDay = (targetDate: Date) => {
    return lessons.filter((lesson: any) => {
      const lessonUserDate = parseISO(lesson.scheduled_start);
      return isSameDay(lessonUserDate, targetDate);
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const syncAppleNow = async () => {
    setIcloudBusy(true);
    try {
      if (!currentUser) return;
      const { data } = await requestICloudSync(currentUser.id);
      refetchLessons();
      setIcloudIssues((data.series || [])
        .filter((row: any) => Boolean(row.error) && !row.requires_assignment && !row.dismissed)
        .map((row: any) => ({ id: row.id, title: row.title, error: row.error, notice_key: row.notice_key })));
      toast.success(tr('icloudSyncResult', { imported: data.imported, exported: data.exported, cancelled: data.cancelled ?? 0 }));
      if (data.unassigned) toast(tr('icloudUnassigned', { count: data.unassigned }));
      if (data.conflicts) toast.error(tr('icloudConflicts', { count: data.conflicts }));
    } catch (error: any) {
      toast.error(error?.response?.data?.detail || tr('icloudSyncFailed'));
    } finally {
      setIcloudBusy(false);
    }
  };

  const deleteIcloudNotice = async (item: (typeof icloudIssues)[number]) => {
    if (!window.confirm(noticeT('confirmDelete'))) return;
    setDeletingNotice(item.id);
    try {
      const { data } = await api.post('/core/calendar/icloud/series/' + item.id + '/notice/', {
        action: 'delete', notice_key: item.notice_key,
      });
      setIcloudIssues((data.series || [])
        .filter((row: any) => Boolean(row.error) && !row.requires_assignment && !row.dismissed)
        .map((row: any) => ({ id: row.id, title: row.title, error: row.error, notice_key: row.notice_key })));
    } catch {
      toast.error(noticeT('deleteFailed'));
    } finally {
      setDeletingNotice(null);
    }
  };

  const requestDeleteBooking = (lessonId: string) => {
    if(familyMode)return;
    const selected = lessons.find((item: any) => item.id === lessonId);
    if (!selected) return;
    setDeleteTarget({
      id: lessonId,
      label: actionsT('lessonAt', {
          name: selected.student_name || selected.band_name || actionsT('lesson'),
          date: format(parseISO(selected.scheduled_start), 'dd.MM.yyyy HH:mm'),
      }),
      isRecurring: Boolean(selected.is_recurring),
      requiresCancellationKind: Boolean(selected.student || selected.student_profile_id)
        && ["private", "makeup"].includes(selected.lesson_type),
      canPermanentlyDelete: currentUser?.role === 'admin'
        && !selected.is_paid
        && !['completed', 'in_progress', 'no_show'].includes(selected.status),
    });
  };

  const deleteBooking = async (scope: LessonDeleteScope, cancellationKind?: LessonCancellationKind) => {
    if (familyMode || !deleteTarget) return;
    if (scope === 'permanent' && !window.confirm(
      actionsT('confirmPermanent')
    )) return;
    if (scope === 'future' && !window.confirm(
      actionsT('confirmFuture')
    )) return;
    const lessonId = deleteTarget.id;
    setDeletingLessonId(lessonId);
    try {
      const response = await api.delete(`/lessons/${lessonId}/`, { params: { scope, ...(scope === "this" && cancellationKind ? { cancellation_kind: cancellationKind } : {}) } });
      toast.success(response.data?.detail || actionsT('deleted'));
      if (response.data?.icloud_synced === false) {
        toast.error(actionsT('icloudNotUpdated'));
      }
      setDeleteTarget(null);
      setShowBookingModal(false);
      resetBooking();
      await refetchLessons();
    } catch (error: any) {
      toast.error(error?.response?.data?.detail || actionsT('deleteFailed'));
    } finally {
      setDeletingLessonId(null);
    }
  };

  const handleBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if(familyMode)return;

    // Manual validation with user-friendly toasts
    if (!newBooking.date) {
      toast.error(tr('messagePleaseSelectADate'));
      return;
    }
    if (!newBooking.time) {
      toast.error(tr('messagePleaseSelectATime'));
      return;
    }
    if (currentUser?.role !== "student" && bookingMode === "special" && !newBooking.guest_name.trim()) {
      toast.error(tr('specialNameRequired'));
      return;
    }
    if (currentUser?.role !== "student" && bookingMode === "individual" && !newBooking.student) {
      toast.error(tr('messagePleaseSelectAStudent'));
      return;
    }
    if (newBooking.status === "cancelled" && (bookingMode === "individual" || (bookingMode==="band"&&newBooking.group_id)) && !newBooking.cancellation_kind) {
      toast.error(tr('cancellationKindRequired'));
      return;
    }
    if (currentUser?.role !== "student" && bookingMode === "band" && !newBooking.band && (!newBooking.group_id || (newBooking.participant_ids?.length || 0)<2)) {
      toast.error(groupT('selectTwo'));
      return;
    }
    if(bookingMode==="band"&&newBooking.group_source==="group"&&newBooking.group_id&&!newBooking.is_online&&!newBooking.group_ha_zone){toast.error(groupT("selectZone"));return;}

    setBookingLoading(true);

    try {
      const startDateTime = new Date(`${newBooking.date}T${newBooking.time}`);
      const endDateTime = addMinutes(startDateTime, newBooking.duration);

      const payload: any = {
        scheduled_start: startDateTime.toISOString(),
        scheduled_end: endDateTime.toISOString(),
        lesson_type: newBooking.lesson_type,
        ...(!editingLessonId || newBooking.statusTouched ? { status: newBooking.status } : {}),
        summary: newBooking.summary,
        guest_name: bookingMode === "special" ? newBooking.guest_name.trim() : "",
        guest_address: bookingMode === "special" ? newBooking.guest_address.trim() : "",
        studio: currentUser?.studio?.id || studios?.[0]?.id,
      };

      if (newBooking.status === "cancelled") {
        payload.cancellation_reason = newBooking.cancellation_reason;
        payload.cancellation_kind = (bookingMode === "individual" || (bookingMode==="band"&&newBooking.group_id)) ? newBooking.cancellation_kind : "";
      }

      if (currentUser?.role === "student") {
        if (newBooking.teacher) payload.teacher = newBooking.teacher;
        payload.student = currentUser.student_profile?.id;
      } else {
        payload.teacher = newBooking.teacher || currentUser?.teacher_profile?.id;

        if (bookingMode === "special") {
          payload.guest_name = newBooking.guest_name.trim();
          payload.guest_address = newBooking.guest_address.trim();
          payload.student = null;
          payload.band = null;
          payload.room = null;
        } else if (bookingMode === "band" && newBooking.group_id) {
          payload.lesson_type="group"; payload.student=null; payload.band=null;
          payload.teaching_family=newBooking.group_source==="group"?null:newBooking.group_id;
          payload.teaching_group=newBooking.group_source==="group"?newBooking.group_id:null;
          payload.group_ha_zone=newBooking.group_source==="group"&&!newBooking.is_online?newBooking.group_ha_zone||"":"";
          payload.participant_ids=newBooking.participant_ids;
          payload.participant_statuses=Object.fromEntries(Object.entries(newBooking.participant_statuses||{}).filter(([id])=>newBooking.participant_ids?.includes(id)));
        } else if (bookingMode === "band" && newBooking.band) {
          payload.band = newBooking.band;
          payload.student = null;
        } else if (bookingMode === "individual" && newBooking.student) {
          payload.student = newBooking.student;
          payload.band = null;
        }

        // New house-call lessons do not need a room. Existing room references
        // are left untouched when editing legacy appointments.
        payload.is_online = newBooking.is_online;
        payload.online_meeting_url = newBooking.is_online ? newBooking.online_meeting_url : "";
      }

      if (!editingLessonId && newBooking.recurrence !== "none") {
        if ((bookingMode !== "individual" && !(bookingMode==="band"&&newBooking.group_id)) || currentUser?.role !== "admin") {
          toast.error(actionsT('recurrenceNotAllowed'));
          return;
        }
        await api.post('/core/calendar/icloud/series/create/', {
          ...payload, frequency: newBooking.recurrence,
          until: newBooking.recurrence_until || null,
        });
        toast.success(actionsT('seriesCreated'));
      } else if (editingLessonId) {
        await api.patch(`/lessons/${editingLessonId}/`, payload);
        toast.success(tr('messageLessonUpdatedSuccessfully'));
      } else {
        await api.post("/lessons/", payload);
        toast.success(tr('messageLessonBookedSuccessfully'));
      }

      setShowBookingModal(false);
      resetBooking();
      refetchLessons();
      if (currentUser?.role === 'admin' && currentUser?.preferences?.technical?.icloud_calendar_url) {
        void requestICloudSync(currentUser.id).then(() => refetchLessons()).catch(() => {
          toast.error(tr('icloudAutoSyncFailed'), { id: 'icloud-auto-sync-failed' });
        });
      }
    } catch (error: any) {
      console.error(error);
      const detail =
        error?.response?.data?.detail || Object.values(error?.response?.data || {})?.[0];
      toast.error(typeof detail === "string" ? detail : tr(editingLessonId ? "bookingUpdateFailed" : "bookingCreateFailed"));
    } finally {
      setBookingLoading(false);
    }
  };

  const getLessonsForSlot = (dayIdx: number, hour: number) => {
    let targetDate = weekDays[dayIdx];

    // Handle overnight logic: if it's an overnight schedule and the hour is in the early morning (<= end),
    // it belongs to the "next day" physically, but same "schedule column".
    if (isOvernight && hour <= businessEnd) {
      targetDate = addDays(targetDate, 1);
    }

    return lessons.filter((lesson: any) => {
      const lessonUserDate = parseISO(lesson.scheduled_start);
      return isSameDay(lessonUserDate, targetDate) && getHours(lessonUserDate) === hour;
    });
  };

  if (lessonsLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
        <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
          {tr('synchronizingSchedule')}
        </p>
      </div>
    );
  }

  return (
    <div className="studiosync-schedule max-w-[1600px] w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-3 print:space-y-2">
      <style jsx global>{`
        .dashboard-main:has(.studiosync-schedule),
        .studiosync-schedule .schedule-scroll-area {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .dashboard-main:has(.studiosync-schedule)::-webkit-scrollbar,
        .studiosync-schedule .schedule-scroll-area::-webkit-scrollbar {
          display: none;
          width: 0;
          height: 0;
        }
        @media screen {
          .dashboard-main:has(.studiosync-schedule) {
            container-type: size;
          }
          .studiosync-schedule .schedule-viewport {
            height: calc(100dvh - 6rem);
            min-height: 360px;
          }
          @supports (height: 100cqh) {
            .studiosync-schedule .schedule-viewport {
              height: 100cqh;
            }
          }
        }
        @media screen {
          /* Fit all month rows into the calendar's available height, including
             six-week months on shorter landscape tablet screens. */
          .studiosync-schedule .schedule-month {
            container-name: schedule-month;
            container-type: size;
          }
          @container schedule-month (max-height: 620px) {
            .schedule-month .schedule-month-weekday {
              padding-top: 0.375rem;
              padding-bottom: 0.375rem;
            }
            .schedule-month .schedule-month-day {
              padding: 0.1875rem 0.25rem;
            }
            .schedule-month .schedule-month-date {
              margin-bottom: 0.125rem;
            }
            .schedule-month .schedule-month-date > span {
              width: 1.125rem;
              height: 1.125rem;
              font-size: 0.6875rem;
            }
            .schedule-month .schedule-month-events > * + * {
              margin-top: 0.125rem;
            }
            .schedule-month .schedule-month-event {
              font-size: 0.625rem;
              line-height: 1.15;
              padding: 0.125rem 0.25rem;
            }
          }
          @container schedule-month (max-height: 460px) {
            .schedule-month .schedule-month-date > span {
              height: 1rem;
            }
            .schedule-month .schedule-month-event {
              padding-top: 1px;
              padding-bottom: 1px;
            }
          }
        }
        @media print {
          .studiosync-schedule .schedule-month {
            height: auto;
          }
          .studiosync-schedule .schedule-month-grid {
            grid-template-rows: none !important;
            grid-auto-rows: minmax(100px, auto);
          }
          .studiosync-schedule .schedule-viewport {
            display: block;
            height: auto;
          }
          .studiosync-schedule .schedule-scroll-area {
            overflow: visible !important;
          }
          nav,
          aside,
          header button,
          .no-print {
            display: none !important;
          }
          main {
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
          }
          .print-full-width {
            width: 100% !important;
            overflow: visible !important;
          }
          table {
            border-collapse: collapse !important;
          }
          td,
          th {
            border: 1px solid #ddd !important;
          }
        }
      `}</style>

      <section className="schedule-viewport flex flex-col gap-3 min-w-0">
      {/* Period Navigation */}
      <div className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 bg-card px-2 sm:px-4 py-1 rounded-design-group border border-border shadow-design no-print shrink-0">
        <div className="flex items-center gap-2 col-start-1 row-start-2 lg:row-start-1">
          <Button variant="ghost" size="icon" onClick={previousPeriod} className="text-secondary-foreground">
          <ChevronLeft className="w-6 h-6" />
        </Button>
          <div className="flex bg-muted p-1 rounded-design-control w-fit shrink-0">
          <button
            onClick={() => setViewMode("week")}
            className={`px-3 sm:px-4 py-1.5 rounded-design-control text-sm font-bold transition-all ${viewMode === "week" ? "bg-card text-foreground shadow-design" : "text-muted-foreground hover:text-secondary-foreground"}`}
          >
            {tr('week')}
          </button>
          <button
            onClick={() => setViewMode("month")}
            className={`px-3 sm:px-4 py-1.5 rounded-design-control text-sm font-bold transition-all ${viewMode === "month" ? "bg-card text-foreground shadow-design" : "text-muted-foreground hover:text-secondary-foreground"}`}
          >
            {tr('month')}
          </button>
        </div>
        </div>
        <div className="col-span-2 lg:col-span-1 col-start-1 lg:col-start-2 row-start-1 justify-self-center"><div className="text-center">
          <div className="flex flex-wrap items-center justify-center gap-x-2">
            <h2 className="text-lg sm:text-xl leading-tight font-black text-foreground tracking-tight">
              {new Intl.DateTimeFormat(locale, {month: "long", year: "numeric"}).format(viewMode === "week" ? weekStart : monthStart)}
            </h2>
            <GestureInfo gestures={familyMode?['calendarSwipe']:['newAppointment','editAppointment','calendarSwipe']}/>
          </div>
          {viewMode === "week" && (
            <p className="text-xs leading-tight font-bold text-muted-foreground uppercase tracking-widest">
              {new Intl.DateTimeFormat(locale, {day: "numeric", month: "short"}).format(weekStart)} — {new Intl.DateTimeFormat(locale, {day: "numeric", month: "short"}).format(addDays(weekStart, 6))}
            </p>
          )}
        </div></div>
        <div className="flex items-center justify-end gap-2 col-start-2 lg:col-start-3 row-start-2 lg:row-start-1">
          <div className="flex justify-end items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-widest hidden lg:inline">{tr('colorBy')}</span>
          <div className="flex bg-muted p-1 rounded-design-control w-fit">
            <button
              onClick={() => setColorMode("status")}
              className={`px-2 sm:px-3 py-1.5 rounded-design-control text-xs font-bold transition-all ${colorMode === "status" ? "bg-card text-foreground shadow-design" : "text-muted-foreground hover:text-secondary-foreground"}`}
            >
              {tr('status')}
            </button>
            <button
              onClick={() => setColorMode("student")}
              className={`px-2 sm:px-3 py-1.5 rounded-design-control text-xs font-bold transition-all ${colorMode === "student" ? "bg-card text-foreground shadow-design" : "text-muted-foreground hover:text-secondary-foreground"}`}
            >
              {tr('student')}
            </button>
            <button
              onClick={() => setColorMode("instrument")}
              className={`px-2 sm:px-3 py-1.5 rounded-design-control text-xs font-bold transition-all ${colorMode === "instrument" ? "bg-card text-foreground shadow-design" : "text-muted-foreground hover:text-secondary-foreground"}`}
            >
              {tr('instrument')}
            </button>
          </div>
        </div>
          <Button variant="ghost" size="icon" onClick={nextPeriod} className="text-secondary-foreground">
          <ChevronRight className="w-6 h-6" />
        </Button>
        </div>
      </div>

      {familyMode&&familyData.error&&<p role="alert" className="text-sm text-error no-print">{tr('messageCouldNotUpdateCalendar')}</p>}

      {/* Print Header */}
      <div className="hidden print:block text-center mb-6">
        <h2 className="text-2xl font-bold text-foreground">
          {viewMode === "week"
            ? tr("printWeekTitle", {from: new Intl.DateTimeFormat(locale, {day: "numeric", month: "long"}).format(weekStart), to: new Intl.DateTimeFormat(locale, {day: "numeric", month: "long", year: "numeric"}).format(addDays(weekStart, 6))})
            : tr("printMonthTitle", {month: new Intl.DateTimeFormat(locale, {month: "long", year: "numeric"}).format(monthStart)})}
        </h2>
      </div>

      {/* Schedule Grid */}
      <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden print-full-width flex flex-col w-full min-w-0 flex-1 min-h-[180px]">
        <div key={viewMode}
          ref={calendarScrollRef}
          onScroll={handleCalendarScroll}
          onTouchStart={handleCalendarTouchStart}
          onTouchMove={handleCalendarTouchMove}
          onTouchEnd={handleCalendarTouchEnd}
          onTouchCancel={() => { swipeStart.current = null; }}
          style={{ touchAction: "pan-y pinch-zoom", scrollBehavior: "auto" }}
          className={`overflow-x-hidden ${viewMode === "week" ? "overflow-y-auto" : "overflow-y-hidden"} overscroll-x-none schedule-scroll-area flex-1 min-h-0 min-w-0 relative isolate`}>
          {viewMode === "week" ? (
            <table data-design-grid className="w-full table-fixed border-separate border-spacing-0">
               <colgroup>
                 <col className="w-[52px] sm:w-[72px]" />
                 {weekDays.map((day) => <col key={day.toISOString()} />)}
               </colgroup>
              <thead className="bg-accent sticky top-0 z-40" style={{ backgroundColor: WEEK_CHROME_COLOR }}>
                <tr>
                  <th className="px-1 h-14 py-1 align-middle text-center text-design-9 sm:text-design-10 font-black text-muted-foreground uppercase tracking-widest z-30 bg-accent border-r border-b border-input/60" style={{ backgroundColor: WEEK_CHROME_COLOR }}>
                    {tr('time')}
                  </th>
                  {weekDays.map((day, idx) => (
                    <th
                      key={idx}
                      className={`px-1 h-14 py-1 align-middle text-center bg-accent border-b border-input/60 ${idx < 6 ? "border-r border-input/60" : ""}`}
                      style={{ backgroundColor: WEEK_CHROME_COLOR }}
                    >
                      <div
                        className={`text-design-9 sm:text-design-10 font-black uppercase tracking-widest leading-tight ${isSameDay(day, new Date()) ? "text-primary-text" : "text-muted-foreground"}`}
                      >
                        {new Intl.DateTimeFormat(locale, {weekday: "short"}).format(day)}
                      </div>
                      <div
                        className={`text-lg sm:text-xl leading-tight font-black ${isSameDay(day, new Date()) ? "text-primary-text" : "text-foreground"}`}
                      >
                        {format(day, "d")}
                      </div>
                    </th>
                  ))}
                </tr>
                {allDayStrips.length > 0 && (
                  <tr data-all-day-strip>
                    <td className="p-0 border-r border-b border-input/60" />
                    <td colSpan={7} className="p-0 border-b border-input/60">
                      <div className="grid grid-cols-7 auto-rows-[20px] gap-y-px py-px">
                        {allDayStrips.map(({event: evt, start, end, lane}) => (
                          <div key={evt.id} title={`${evt.feed_name}: ${evt.title}`}
                            className="mx-px min-w-0 px-1 rounded-design-control border-l-2 truncate text-design-10 leading-[20px] font-medium text-foreground"
                            style={{gridColumn: `${start + 1} / ${end + 1}`, gridRow: lane + 1, borderColor: evt.feed_color, backgroundColor: `color-mix(in srgb, ${evt.feed_color} 14%, hsl(var(--card)))`}}>
                            {evt.title || evt.feed_name}
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </thead>
              <tbody>
                {timeSlots.map((hour) => (
                  <tr key={hour} className={`group h-[84px] ${hour % 2 === 0 ? "bg-muted/80" : "bg-card"}`}>
                    <td className="h-[84px] p-0 text-xs font-bold text-muted-foreground border-r border-input/60 bg-accent z-10 text-center align-top" style={{ backgroundColor: WEEK_CHROME_COLOR }}>
                      <div className="relative h-[84px]">
                        <span className={`absolute inset-x-0 top-1 ${showNowLine && ((hour === nowHour && nowOffset < 22) || (hour === nowHour + 1 && nowOffset > WEEK_HOUR_HEIGHT - 12)) ? "invisible" : ""}`}>{formatGridHour(hour)}</span>
                        {showNowLine && hour === nowHour && (
                          <>
                            <div ref={nowLineRef} aria-hidden="true" className="no-print pointer-events-none absolute left-0 -right-px z-30 h-px bg-error/40" style={{ top: nowOffset }} />
                            <span className="no-print pointer-events-none absolute left-1 z-30 -translate-y-1/2 px-0.5 text-design-10 font-normal leading-none tabular-nums text-error" style={{ backgroundColor: WEEK_CHROME_COLOR, top: hour === businessStart ? Math.max(8, nowOffset) : nowOffset }}>{nowLabel}</span>
                          </>
                        )}
                      </div>
                    </td>
                    {weekDays.map((day, dayIdx) => {
                      const slotLessons = getLessonsForSlot(dayIdx, hour);
                      return (
                        <td
                          key={dayIdx}
                          onDoubleClick={() => {
                            if (!familyMode && slotLessons.length === 0) {
                              const dateStr = format(weekDays[dayIdx], "yyyy-MM-dd");
                              const hourStr = `${hour.toString().padStart(2, "0")}:00`;
                              resetBooking();
                              setNewBooking((previous) => ({
                                ...previous,
                                date: dateStr,
                                time: hourStr,
                              }));
                              setEditingLessonId(null);
                              setBookingMode("individual");
                              setShowBookingModal(true);
                            }
                          }}
                          className={`h-[84px] p-0 align-top border-b border-border/70 transition-colors hover:bg-information-soft/40 ${dayIdx < 6 ? "border-r border-border/70" : ""} ${hour % 2 === 0 ? "bg-muted/80" : "bg-card"}`}
                        >
                          <div className="relative h-[84px] overflow-visible">
                              {showNowLine && hour === nowHour && (
                                <div aria-hidden="true" className="no-print pointer-events-none absolute left-0 -right-px z-30 h-px bg-error/40" style={{ top: nowOffset }} />
                              )}
                              {slotLessons.map((lesson: any) => (
                                <div
                                  key={lesson.id}
                                  onClick={familyMode?e=>{e.stopPropagation();setSelectedAppointment(lesson)}:undefined}
                                  role={familyMode?"button":undefined}
                                  tabIndex={familyMode?0:undefined}
                                  onKeyDown={familyMode?e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedAppointment(lesson)}}:undefined}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenEditModal(lesson);
                                  }}
                                  style={{
                                    ...getLessonColorStyles(lesson),
                                    ...(familyMode&&lanes.get(lesson.id)!.count>1?{
                                      left:`calc(${100*lanes.get(lesson.id)!.lane/lanes.get(lesson.id)!.count}% + 2px)`,
                                      right:`calc(${100*(lanes.get(lesson.id)!.count-lanes.get(lesson.id)!.lane-1)/lanes.get(lesson.id)!.count}% + 2px)`
                                    }:{}),
                                    top: (getMinutes(parseISO(lesson.scheduled_start)) / 60) * WEEK_HOUR_HEIGHT,
                                    height: Math.max(24, (lesson.duration_minutes / 60) * WEEK_HOUR_HEIGHT),
                                  }}
                                  title={`${format(parseISO(lesson.scheduled_start), "HH:mm")} – ${format(parseISO(lesson.scheduled_end), "HH:mm")} · ${lesson.student_name || lesson.band_name || actionsT('lesson')}${participantNames(lesson)?" · "+participantNames(lesson):""}${lesson.student_instrument?" · "+lesson.student_instrument:""}`}
                                  className={`
                                    absolute inset-x-1 z-10 overflow-hidden px-1 py-0.5 rounded-design-control border-l-[3px] shadow-design hover:shadow-design transition-all cursor-pointer group/card
                                    ${(colorMode === "status" || lesson.status === "scheduled" || lesson.status === "cancelled" || lesson.status === "completed" || lesson.status === "in_progress" || lesson.status === "no_show") ? (
                                      lesson.status === "scheduled" ? "bg-information-soft border-information/30 text-information cursor-pointer hover:bg-information-soft" :
                                        lesson.status === "completed" ? "bg-success-soft border-success" :
                                          lesson.status === "in_progress" ? "bg-accent border-highlight text-accent-foreground" : ((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? "bg-warning-soft border-warning" : lesson.status === "no_show" ? "bg-error-soft border-error text-error" : lesson.status === "cancelled" ? "bg-error-soft border-error" : ""
                                    ) : ""}
                                  `}
                                >
                                  <div className="flex justify-between items-start gap-0.5 sm:gap-1">
                                    <div
                                      className={`font-bold text-design-10 sm:text-xs truncate leading-tight ${((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? "text-foreground" : colorMode !== "status" ? "" : "text-foreground"}`}
                                      style={colorMode !== "status" && !((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? { color: "var(--dynamic-text-dark)" } : {}}
                                    >
                                      {lesson.band_name ||
                                        lesson.student_name ||
                                        (lesson.lesson_type
                                          ? lesson.lesson_type.charAt(0).toUpperCase() +
                                          lesson.lesson_type.slice(1)
                                          : "Event")}
                                    </div>
                                    <div className="flex items-center gap-0.5 sm:gap-1">
                                      {hasExternalConflict(lesson) && (
                                        <span title={tr('overlapsWithAnExternalCalendarEvent')} className="w-2 h-2 rounded-full bg-warning shrink-0" />
                                      )}
                                      {lesson.duration_minutes !== 60 && (
                                        <span
                                          className={`text-design-8 sm:text-design-9 font-black uppercase px-0.5 sm:px-1 rounded ${colorMode !== "status" ? "" : "bg-card/50 text-muted-foreground"}`}
                                          style={colorMode !== "status" ? { backgroundColor: "hsl(var(--card))", color: "var(--dynamic-text)" } : {}}
                                        >
                                          {lesson.duration_minutes}m
                                        </span>
                                      )}
                                      {lesson.is_online ? (
                                        <span
                                          className={`text-design-8 sm:text-design-9 font-black uppercase px-0.5 sm:px-1 rounded truncate max-w-[35px] sm:max-w-[50px] ${colorMode !== "status" ? "" : "bg-accent text-accent-foreground"}`}
                                          style={colorMode !== "status" ? { backgroundColor: "hsl(var(--card))", color: "var(--dynamic-text)" } : {}}
                                        >
                                          {tr('online')}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                  <p
                                    className={`text-design-9 sm:text-design-10 leading-tight font-medium truncate ${((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? "text-muted-foreground group-hover/card:text-secondary-foreground" : colorMode !== "status" ? "" : "text-muted-foreground group-hover/card:text-secondary-foreground"}`}
                                    style={colorMode !== "status" && !((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? { color: "var(--dynamic-text-light)" } : {}}
                                  >
                                    {lesson.student_instrument}
                                  </p>
                                  {participantNames(lesson)&&<p className="text-design-9 sm:text-design-10 leading-tight truncate" title={participantNames(lesson)}>{participantNames(lesson)}</p>}
                                  {!lesson.is_online && lesson.student_address && (
                                    <p className="text-design-9 sm:text-design-10 leading-tight truncate text-secondary-foreground"
                                       title={lesson.student_address}>
                                      {lesson.student_address}
                                    </p>
                                  )}
                                </div>
                              ))}
                              {/* External events use the same minute scale as lessons. */}
                              {getExternalEventsForSlot(dayIdx, hour).map((evt) => (
                                <div
                                  key={evt.id}
                                  title={`${evt.feed_name}: ${evt.title}${evt.location ? ` @ ${evt.location}` : ""}`}
                                  className="absolute inset-x-1 z-20 overflow-hidden p-1 rounded-design-control border border-dashed shadow-design text-design-10 truncate"
                                  style={{
                                    top: (getMinutes(parseISO(evt.start_dt)) / 60) * WEEK_HOUR_HEIGHT,
                                    height: Math.max(24, ((parseISO(evt.end_dt).getTime() - parseISO(evt.start_dt).getTime()) / 3600000) * WEEK_HOUR_HEIGHT),
                                    borderColor: evt.feed_color,
                                    color: "hsl(var(--foreground))",
                                    backgroundColor: `color-mix(in srgb, ${evt.feed_color} 14%, hsl(var(--card)))`,
                                  }}
                                >
                                  <Globe className="inline w-2.5 h-2.5 mr-0.5 shrink-0" />
                                  {evt.title || evt.feed_name}
                                </div>
                              ))}
                            </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {/* The lower boundary is 22:00, not another bookable 22:00–23:00 slot. */}
                <tr aria-hidden="true">
                  <td className="px-2 py-2 text-xs font-bold text-muted-foreground border-r border-input/60 bg-accent sticky left-0 text-center" style={{ backgroundColor: WEEK_CHROME_COLOR }}>
                    {formatGridHour(businessEnd)}
                  </td>
                  {weekDays.map((day,idx)=><td key={day.toISOString()} className={`border-t border-border bg-card ${idx<6?"border-r border-border/70":""}`}/>)}
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="schedule-month flex flex-col h-full w-full min-h-0 min-w-0">
              <div className="grid grid-cols-7 bg-muted/80 backdrop-blur-sm sticky top-0 z-20 border-b border-border shrink-0">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((dayName) => (
                  <div key={dayName} className="schedule-month-weekday py-3 px-2 text-center text-design-10 sm:text-xs font-black text-muted-foreground uppercase tracking-widest border-r border-border last:border-0">
                    {dayName}
                  </div>
                ))}
              </div>
              <div className="schedule-month-grid flex-1 min-h-0 min-w-0 grid grid-cols-7" style={{ gridTemplateRows: `repeat(${monthWeekCount}, minmax(0, 1fr))` }}>
                {monthDays.map((day) => {
                  const isCurrentMonth = isSameMonth(day, monthStart);
                  const isToday = isSameDay(day, new Date());
                  const dayLessons = getLessonsForDay(day);

                  return (
                    <div
                      key={day.toISOString()}
                      onDoubleClick={() => {
                        if(familyMode)return;
                        const dateStr = format(day, "yyyy-MM-dd");
                        const hourStr = bookingDefaults.time;
                        resetBooking();
                        setNewBooking((previous) => ({
                          ...previous,
                          date: dateStr,
                          time: hourStr,
                        }));
                        setEditingLessonId(null);
                        setBookingMode("individual");
                        setShowBookingModal(true);
                      }}
                      className={`schedule-month-day min-h-0 min-w-0 overflow-hidden border-b border-r border-border p-1 sm:p-2 hover:bg-accent/50 transition-colors ${!isCurrentMonth ? "bg-muted/40" : ""} flex flex-col`}
                    >
                      <div className="schedule-month-date flex justify-end mb-1 shrink-0">
                        <span className={`text-xs sm:text-sm font-bold w-6 h-6 flex items-center justify-center rounded-full ${isToday ? "bg-primary text-primary-foreground" : isCurrentMonth ? "text-foreground" : "text-muted-foreground"}`}>
                          {format(day, "d")}
                        </span>
                      </div>
                      <div className="schedule-month-events flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto space-y-1 schedule-scroll-area">
                        {getAllDayEventsForDay(day).map(evt => (
                          <div key={evt.id} title={`${evt.feed_name}: ${evt.title}`}
                            className="schedule-month-event px-1.5 py-0.5 rounded w-full truncate border-l-2 text-design-9 sm:text-design-10 text-foreground"
                            style={{borderColor: evt.feed_color, backgroundColor: `color-mix(in srgb, ${evt.feed_color} 14%, hsl(var(--card)))`}}>
                            {evt.title || evt.feed_name}
                          </div>
                        ))}
                        {dayLessons.map((lesson: any) => (
                          <div
                            key={lesson.id}
                            title={lesson.student_address || undefined}
                            onClick={familyMode?e=>{e.stopPropagation();setSelectedAppointment(lesson)}:undefined}
                            role={familyMode?"button":undefined}
                            tabIndex={familyMode?0:undefined}
                            onKeyDown={familyMode?e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedAppointment(lesson)}}:undefined}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              handleOpenEditModal(lesson);
                            }}
                            style={getLessonColorStyles(lesson)}
                            className={`
                              schedule-month-event px-1.5 py-1 rounded w-full truncate border-l-2 shadow-design hover:shadow-design cursor-pointer text-left relative
                              ${(colorMode === "status" || lesson.status === "scheduled" || lesson.status === "cancelled" || lesson.status === "completed" || lesson.status === "in_progress" || lesson.status === "no_show") ? (
                                lesson.status === "scheduled" ? "bg-information-soft border-information/30 text-information" :
                                  lesson.status === "completed" ? "bg-success-soft border-success text-success" :
                                    lesson.status === "in_progress" ? "bg-accent border-highlight text-accent-foreground" : ((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? "bg-warning-soft border-warning text-warning" : lesson.status === "no_show" ? "bg-error-soft border-error text-error" : lesson.status === "cancelled" ? "bg-error-soft border-error text-error" : ""
                              ) : ""}
                            `}
                          >
                            {hasExternalConflict(lesson) && (
                              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-warning" title={tr('conflictsWithExternalCalendarEvent')} />
                            )}
                            <span
                              className={`text-design-9 sm:text-design-10 font-bold ${colorMode !== "status" ? "" : ""}`}
                              style={colorMode !== "status" && !((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? { color: "var(--dynamic-text-dark)" } : {}}
                            >
                              {new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hour12: !use24Hour}).format(parseISO(lesson.scheduled_start))}
                            </span>
                            <span
                              className={`text-design-9 sm:text-design-10 font-medium ml-1 ${colorMode !== "status" ? "" : ""}`}
                              style={colorMode !== "status" && !((lesson.status === "cancelled" || lesson.status === "no_show") && lesson.cancellation_kind === "non_teaching_day") ? { color: "var(--dynamic-text)" } : {}}
                            >
                              {lesson.band_name || lesson.student_name || (lesson.lesson_type ? lesson.lesson_type.charAt(0).toUpperCase() + lesson.lesson_type.slice(1) : "Event")}
                            </span>
                            {participantNames(lesson)&&<div className="text-design-9 sm:text-design-10 truncate" title={[participantNames(lesson),lesson.student_instrument].filter(Boolean).join(" · ")}>{[participantNames(lesson),lesson.student_instrument].filter(Boolean).join(" · ")}</div>}
                          </div>
                        ))}
                        {/* External events in month view */}
                        {getExternalEventsForDay(day).map((evt) => (
                          <div
                            key={evt.id}
                            title={`${evt.feed_name}: ${evt.title}`}
                            className="schedule-month-event px-1.5 py-1 rounded w-full truncate border border-dashed text-design-9 sm:text-design-10"
                            style={{
                              borderColor: evt.feed_color,
                              color: "hsl(var(--foreground))",
                              backgroundColor: `color-mix(in srgb, ${evt.feed_color} 14%, hsl(var(--card)))`,
                            }}
                          >
                            <Globe className="inline w-2 h-2 mr-0.5" />
                            {evt.title || evt.feed_name}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Calendar actions, visible in the first viewport */}
      <div className="flex flex-wrap justify-center items-center gap-2 sm:gap-3 shrink-0 no-print">
          {!familyMode && ["admin", "teacher", "student"].includes(currentUser?.role || "") && (
            <Button
              onClick={() => {
                resetBooking();
                setShowBookingModal(true);
              }}
              size="sm"
              className="gap-2"
            >
              <Plus className="w-4 h-4" />
              {tr('newBooking')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchLessons()}
            title={tr('refresh')}
            className="px-4"
          >
            <RefreshCw className={`w-4 h-4 ${lessonsLoading ? "animate-spin" : ""}`} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUse24Hour(!use24Hour)}
            className="gap-2"
            title={tr("timezoneLabel", {timezone: localTimeZone})}
          >
            <Clock className="w-4 h-4" />
            <span className="inline">
              {use24Hour ? "24h" : "12h"} <span className="text-design-9 text-muted-foreground font-bold ml-1">{shortTimeZone}</span>
            </span>
          </Button>
          {!familyMode&&<Button
            variant="outline"
            size="sm"
            onClick={() => setShowSubscribeModal(true)}
            className="gap-2"
          >
            <Link className="w-4 h-4" />
            <span className="inline">{tr('subscribe')}</span>
          </Button>}
          {hasIcloudCalendar && (
            <Button type="button" variant="outline" size="sm" onClick={() => void syncAppleNow()}
              disabled={icloudBusy} className="gap-2" title={tr('icloudSyncTooltip')}>
              <RefreshCw className={`w-4 h-4 ${icloudBusy ? 'animate-spin' : ''}`} />
              <span className="inline">{tr('icloudSync')}</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="gap-2"
          >
            <Printer className="w-4 h-4" />
            <span className="inline">{tr('print')}</span>
          </Button>
          <Button variant="default" size="sm" className="gap-2" onClick={goToToday}>
            <CalendarIcon className="w-4 h-4" />
            {tr('today')}
          </Button>
      </div>
      </section>

      {icloudIssues.length > 0 && (
        <section role="alert" className="no-print rounded-design-control border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-bold">{tr('icloudIssues')}</h2>
            <button type="button" onClick={() => setIcloudIssues([])}
              className="rounded-design-control border border-warning/30 px-2 py-1 text-xs font-semibold">
              {common('close')}
            </button>
          </div>
          {icloudIssues.map(item => (
            <div key={item.id} className="mt-2 rounded-design-control bg-card/75 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{item.title}</strong>
                <button type="button" disabled={icloudBusy || deletingNotice !== null}
                  onClick={() => void deleteIcloudNotice(item)}
                  title={noticeT('delete')} aria-label={noticeT('delete') + ': ' + item.title}
                  className="inline-flex items-center gap-1 text-xs text-destructive rounded border border-input px-2 py-1 bg-card">
                  <Trash2 className="h-3.5 w-3.5" /> {noticeT('delete')}
                </button>
              </div>
              <p className="mt-1 whitespace-pre-line">{item.error}</p>
            </div>
          ))}
        </section>
      )}

      {/* ── External Calendars Panel ─────────────────────────────────────── */}
      {!familyMode&&<div className="bg-card rounded-design-group border border-border shadow-design overflow-hidden no-print">
        <button
          onClick={() => setShowExternalPanel(!showExternalPanel)}
          className="w-full flex items-center justify-between px-6 py-4 hover:bg-accent transition-colors text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-design-control bg-information-soft flex items-center justify-center">
              <Globe className="w-4 h-4 text-information" />
            </div>
            <div>
              <h3 className="font-bold text-foreground text-sm">{tr('externalCalendars')}</h3>
              <p className="text-xs text-muted-foreground">
                {externalFeeds.length === 0
                  ? tr("importFeedsInfo")
                  : tr("activeFeedsCount", {active: externalFeeds.filter(f => f.is_enabled).length, total: externalFeeds.length})}
              </p>
            </div>
          </div>
          <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showExternalPanel ? "rotate-90" : ""}`} />
        </button>

        {showExternalPanel && (
          <div className="border-t border-border p-6 space-y-6">

            {/* Feed List */}
            {feedsLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                {tr('loadingCalendars')}
              </div>
            ) : externalFeeds.length > 0 ? (
              <div className="space-y-2">
                {externalFeeds.map((feed) => (
                  <div
                    key={feed.id}
                    className="flex items-center gap-3 p-3 rounded-design-control border border-border hover:border-border transition-colors bg-muted/50"
                  >
                    {/* Color swatch */}
                    <div
                      className="w-3 h-3 rounded-full shrink-0 border-2"
                      style={{ backgroundColor: feed.color, borderColor: feed.color }}
                    />
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-semibold truncate ${!feed.is_enabled ? "text-muted-foreground" : "text-foreground"}`}>
                        {feed.name}
                      </p>
                      <p className="text-design-10 text-muted-foreground truncate">
                        {feed.last_synced_at
                          ? tr("feedSyncInfo", {count: feed.event_count, date: new Intl.DateTimeFormat(locale, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}).format(parseISO(feed.last_synced_at))})
                          : tr("notYetSynced")}
                        {feed.last_error && (
                          <span className="ml-1 text-error">· {tr("feedError")}: {feed.last_error.slice(0, 40)}</span>
                        )}
                      </p>
                    </div>
                    {/* Actions */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleRefreshFeed(feed.id)}
                        disabled={refreshingFeedId === feed.id}
                        title={tr('syncNow')}
                        className="p-1.5 rounded-design-control hover:bg-accent text-muted-foreground hover:text-secondary-foreground transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingFeedId === feed.id ? "animate-spin" : ""}`} />
                      </button>
                      <button
                        onClick={() => handleToggleFeed(feed)}
                        title={feed.is_enabled ? tr("hideEvents") : tr("showEvents")}
                        className="p-1.5 rounded-design-control hover:bg-accent transition-colors"
                      >
                        {feed.is_enabled
                          ? <ToggleRight className="w-4 h-4 text-information" />
                          : <ToggleLeft className="w-4 h-4 text-muted-foreground" />}
                      </button>
                      <button
                        onClick={() => handleDeleteFeed(feed.id)}
                        title={tr('removeCalendar')}
                        className="p-1.5 rounded-design-control hover:bg-error-soft text-muted-foreground hover:text-error transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground italic">
                {tr('noExternalCalendarsYetAddOneBelow')}
              </p>
            )}

            {/* Add feed form */}
            <form onSubmit={handleAddFeed} className="space-y-3">
              <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{tr('addCalendar')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2">
                <input
                  type="text"
                  placeholder={tr('nameEGMyGoogleCalendar')}
                  value={newFeedName}
                  onChange={(e) => setNewFeedName(e.target.value)}
                  className="px-3 py-2 text-sm border border-border rounded-design-control bg-muted outline-none focus:border-ring focus:bg-card transition-colors"
                />
                <input
                  type="text"
                  placeholder={tr('icalURLHttpsOrWebcal')}
                  value={newFeedUrl}
                  onChange={(e) => setNewFeedUrl(e.target.value)}
                  className="px-3 py-2 text-sm border border-border rounded-design-control bg-muted font-mono outline-none focus:border-ring focus:bg-card transition-colors"
                />
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground shrink-0">{tr('color')}</label>
                  <input
                    type="color"
                    value={newFeedColor}
                    onChange={(e) => setNewFeedColor(e.target.value)}
                    className="w-9 h-9 rounded-design-control border border-border cursor-pointer p-0.5 bg-card"
                  />
                </div>
                <Button type="submit" disabled={addingFeed} className="gap-2 whitespace-nowrap">
                  {addingFeed ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Add
                </Button>
              </div>
              <div className="bg-information-soft border border-information/30 rounded-design-control px-3 py-2 flex gap-2 items-start">
                <Info className="w-4 h-4 text-information mt-0.5 shrink-0" />
                <p className="text-xs text-information">
                  {tr('worksWith')} <strong>{tr('googleCalendar')}</strong>, <strong>{tr('appleICal')}</strong>, <strong>{tr('outlook')}</strong>, and any
                  service that offers a public <code>.ics</code> feed URL. Events appear as overlays on your schedule.
                </p>
              </div>
            </form>
          </div>
        )}
      </div>}

      {!familyMode&&<><LessonBookingDialog
        open={showBookingModal}
        onOpenChange={(open) => { setShowBookingModal(open); if (!open) resetBooking(); }}
        editingLessonId={editingLessonId}
        newBooking={newBooking}
        setNewBooking={setNewBooking}
        bookingMode={bookingMode}
        setBookingMode={setBookingMode}
        bookingLoading={bookingLoading}
        deletingLessonId={deletingLessonId}
        onSubmit={handleBooking}
        onDelete={requestDeleteBooking}
        students={students}
        teachers={teachers}
        bands={bands}
        preferredTeacherId={preferredTeacherId}
        use24Hour={use24Hour}
      />

      <LessonDeleteDialog
        target={deleteTarget}
        busy={deletingLessonId !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(scope) => void deleteBooking(scope)}
      />

      {/* Subscribe Modal */}
      <Dialog open={showSubscribeModal} onOpenChange={setShowSubscribeModal} size="md">
        <DialogHeader title={tr('subscribe')} />
        <DialogContent>
          <div className="space-y-6">
            <div className="bg-information-soft border border-information/30 p-4 rounded-design-control flex gap-3">
              <Info className="w-5 h-5 text-information shrink-0" />
              <p className="text-sm text-information font-medium">
                {tr('useThisLinkToSubscribeInYourCalendarAppGoogleCalendarICalEtc')}
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-black text-muted-foreground uppercase tracking-widest">
                {tr('feedURL')}
              </label>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/calendar/my/lessons.ics`}
                  className="flex-1 px-4 py-3 bg-muted border border-border rounded-design-control text-sm font-mono text-secondary-foreground outline-none"
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `${window.location.origin}/api/calendar/my/lessons.ics`
                    );
                    toast.success(tr('messageCopied'));
                  }}
                >
                  {tr('copy')}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => setShowSubscribeModal(false)}
            className="w-full"
          >
            {tr('close')}
          </Button>
        </DialogFooter>
      </Dialog></>}
      {familyMode&&selectedAppointment&&<Dialog open={true} onOpenChange={open=>{if(!open)setSelectedAppointment(null)}} size="md">
        <DialogHeader title={selectedAppointment.student_name}/>
        <DialogContent>
          <div className="space-y-4">
            <div className="rounded-design-control border border-border bg-muted p-4 space-y-1">
              <p className="font-bold">{new Intl.DateTimeFormat(locale,{dateStyle:'full'}).format(parseISO(selectedAppointment.scheduled_start))}</p>
              <p>{new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hour12:!use24Hour}).format(parseISO(selectedAppointment.scheduled_start))} – {new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hour12:!use24Hour}).format(parseISO(selectedAppointment.scheduled_end))} · {selectedAppointment.duration_minutes} min</p>
              <p className="text-sm text-muted-foreground">{selectedAppointment.teacher_name}</p>
            </div>
            {selectedAppointment.family_participants.map(p=><div key={p.id} className="flex items-center justify-between gap-3"><span className="min-w-0"><strong>{p.name}</strong><span className="block text-xs text-muted-foreground">{p.instrument}</span></span><span className="text-sm">{familyT('lessonStatus.'+(['scheduled','in_progress','completed','cancelled','no_show'].includes(p.status)?p.status:'scheduled'))}</span></div>)}
            {selectedAppointment.is_online&&/^https?:\/\//i.test(selectedAppointment.online_meeting_url)&&<a className="text-primary-text underline" href={selectedAppointment.online_meeting_url} target="_blank" rel="noopener noreferrer">{tr('onlineLesson')}</a>}
          </div>
        </DialogContent>
        <DialogFooter><Button variant="secondary" onClick={()=>setSelectedAppointment(null)}>{common('close')}</Button></DialogFooter>
      </Dialog>}
    </div>
  );
}
