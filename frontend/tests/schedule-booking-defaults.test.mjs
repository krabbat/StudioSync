import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

const page = source('components/ScheduleWorkspace.tsx')
const list = source('components/LessonsWorkspace.tsx')
const editor = source('components/LessonBookingDialog.tsx')

test('MUSart weekly timetable stays fixed at 13:00–22:00', () => {
    assert.match(page, /const businessStart = familyMode \? Math.min\(13,/)
    assert.match(page, / : 13;/)
    assert.match(page, /const businessEnd = familyMode \? Math.max\(22,/)
    assert.match(page, /\}\)\) : 22;/)
    assert.match(page, /time: bookingDefaults\.time/)
    assert.match(page, /businessStart\.toString\(\)\.padStart\(2, "0"\)/)
    assert.match(page, /length: businessEnd - businessStart \}/)
    assert.doesNotMatch(page, /businessEnd - businessStart \+ 1/)
    assert.match(page, /formatGridHour\(businessEnd\)/)
    assert.match(editor, /editingLessonId && newBooking\.time && !timeOptions\.includes\(newBooking\.time\)/)
    assert.doesNotMatch(page, /currentStudio\?\.settings\?\.business_start_hour \?\? 8/)
})

test('schedule and teaching planning use exactly the same booking component', () => {
    assert.match(page, /import LessonBookingDialog.*from "@\/components\/LessonBookingDialog"/)
    assert.match(list, /import LessonBookingDialog.*from '@\/components\/LessonBookingDialog'/)
    assert.match(page, /<LessonBookingDialog\s/)
    assert.match(list, /<LessonBookingDialog\s/)
    assert.match(page, /onSubmit=\{handleBooking\}/)
    assert.match(list, /onSubmit=\{saveLessonBooking\}/)
    assert.doesNotMatch(list, /lessonData|setLessonData|isSpecialBooking/)
    assert.match(editor, /tr\(['"]bookingNotes['"]\)/)
    assert.match(editor, /tr\(['"]modeSpecial['"]\)/)
    for (const language of ['de', 'en']) {
        const schedule = JSON.parse(source('messages/' + language + '.json')).Schedule
        assert.ok(schedule.bookingNotes)
        assert.ok(schedule.modeSpecial)
    }
    assert.match(editor, /newBooking\.cancellation_reason/)
})

test('new appointments default to the real Peter Sartori teacher record', () => {
    assert.match(page, /toLocaleLowerCase\("de-DE"\) === "peter sartori"/)
    assert.match(list, /toLocaleLowerCase\('de-DE'\) === 'peter sartori'/)
    assert.match(editor, /teacherManuallyChanged\.current = false/)
    assert.match(editor, /!teacherManuallyChanged\.current/)
    assert.match(editor, /teacherManuallyChanged\.current = true/)
    assert.match(editor, /!editingLessonId && preferredTeacherId/)
})

test('student selection uses the same contract-based lesson length everywhere', () => {
    assert.match(editor, /"\/students\/" \+ encodeURIComponent\(studentId\) \+ "\/contract\/"/)
    assert.match(editor, /data\.contract\?\.lesson_minutes/)
    assert.match(editor, /minutes === 30 \|\| minutes === 45 \|\| minutes === 60/)
    assert.match(editor, /prev\.student === studentId/)
    assert.match(editor, /!open \|\| editingLessonId \|\| bookingMode !== "individual"/)
})

test('editing existing lessons preserves their teacher, duration and notes', () => {
    assert.match(page, /teacher: lesson\.teacher \|\| ""/)
    assert.match(page, /duration: lesson\.duration_minutes/)
    assert.match(list, /duration: lesson\.duration_minutes \|\| Math\.round/)
    assert.match(list, /summary: lesson\.summary \|\| ''/)
    assert.match(editor, /durationManuallyChanged\.current = true/)
    assert.match(editor, /if \(!active \|\| durationManuallyChanged\.current\) return/)
})

test('new appointments from both weekly and monthly views clear edit state', () => {
    const uses = page.match(/resetBooking\(\);\s*setNewBooking\(\(previous\) => \(\{/g) || []
    assert.equal(uses.length, 2)
    assert.match(page, /setEditingLessonId\(null\)/)
    assert.match(list, /const openNewLesson = \(\) => \{/)
})

test('alternating template surfaces remain visible in all seven days', () => {
    assert.match(page, /hour % 2 === 0 \? "bg-muted\/80" : "bg-card"/)
    assert.match(page, /border-b border-border\/70/)
    assert.match(page, /weekDays\.map\(\(day, dayIdx\) => \{/)
    assert.match(page, /getMinutes\(parseISO\(lesson\.scheduled_start\)\)/)
    assert.match(page, /WEEK_HOUR_HEIGHT/)
})

test('weekday headers and the time rail share one opaque template color', () => {
    assert.match(page, /const WEEK_CHROME_COLOR = "var\(--design-calendar-chrome, #e2e8f0\)";/)
    assert.match(page, /<thead className="bg-accent sticky top-0/)
    assert.equal((page.match(/style=\{\{ backgroundColor: WEEK_CHROME_COLOR \}\}/g) || []).length, 5)
    assert.doesNotMatch(page, /bg-accent\/80/)
})

test('status palettes apply consistently in week, month and planning list', () => {
    const statusGuard = 'colorMode === "status" || lesson.status === "scheduled" || lesson.status === "cancelled" || lesson.status === "completed"'
    assert.equal(page.split(statusGuard).length - 1, 3)
    assert.equal((page.match(/lesson\.status === "cancelled" \? "bg-error-soft border-error/g) || []).length, 2)
    assert.equal((page.match(/lesson\.status === "completed" \? "bg-success-soft border-success/g) || []).length, 2)
    assert.equal((page.match(/lesson\.status === "scheduled" \? "bg-information-soft border-information\/30 text-information/g) || []).length, 2)
    assert.match(list, /scheduled: 'bg-information-soft text-information border-information\/30'/)
    assert.match(list, /completed: 'bg-success-soft text-success border-success\/30'/)
    assert.doesNotMatch(list, /<tr[^>]*bg-success-soft/)
})

test('calendar cancellation origin is chosen in both entry points and translated', () => {
    const de = JSON.parse(source('messages/de.json')).Schedule
    const en = JSON.parse(source('messages/en.json')).Schedule
    for (const lang of [de, en]) {
        for (const key of [
            'cancellationKind', 'chooseCancellationKind',
            'studentCancelledCredited', 'teacherCancelledNotCredited',
            'studentCancellationQuotaNote', 'teacherCancellationQuotaNote',
            'cancellationKindRequired',
        ]) assert.ok(lang[key], 'Missing cancellation translation: ' + key)
    }
    assert.match(editor, /cancellation_kind: "" \| "student_cancelled" \| "teacher_cancelled"/)
    assert.match(editor, /value=\{newBooking\.cancellation_kind\}/)
    assert.match(editor, /<option value="teacher_cancelled">/)
    assert.match(editor, /<option value="student_cancelled">/)
    assert.match(page, /payload\.cancellation_kind = bookingMode === "individual"/)
    assert.match(list, /payload\.cancellation_kind = bookingMode === 'individual'/)
    assert.match(page, /cancellation_kind: lesson\.cancellation_kind \|\| ""/)
    assert.match(list, /cancellation_kind: lesson\.cancellation_kind \|\| ''/)
    assert.match(page, /requiresCancellationKind:/)
    assert.match(list, /requiresCancellationKind:/)
    assert.match(page, /cancellation_kind: cancellationKind/)
    assert.match(list, /cancellation_kind: cancellationKind/)
})

test('running status is not offered in the shared lesson editor', () => {
    assert.doesNotMatch(editor, /<option value="in_progress">/)
    for (const status of ['scheduled', 'completed', 'cancelled', 'no_show']) {
        assert.match(editor, new RegExp('<option value="' + status + '">'))
    }
})

test('shared booking date controls are constrained to their grid cells for WebKit', () => {
    const dates = [...editor.matchAll(/<input\s+type="date"[\s\S]*?\/>/g)]
    assert.equal(dates.length, 2)
    for (const [date] of dates) {
        assert.match(date, /WebkitAppearance: "none"/)
        assert.match(date, /minWidth: 0, maxWidth: "100%", boxSizing: "border-box"/)
        assert.match(date, /w-full min-w-0 max-w-full box-border/)
    }
    const time = editor.match(/<select\s+required\s+value=\{newBooking\.time\}[\s\S]*?<\/select>/)?.[0]
    assert.ok(time)
    assert.match(time, /w-full min-w-0 max-w-full box-border/)
})


test('only status and cancellation type use a desktop listbox while keeping the native touch picker', () => {
    assert.equal((editor.match(/<BookingEditSelect\s/g) || []).length, 2)
    assert.match(editor, /id="lesson-booking-status"\s+value=\{newBooking.status\}/)
    assert.match(editor, /id="lesson-cancellation-kind"\s+required\s+nativeArrow\s+value=\{newBooking.cancellation_kind\}/)
    assert.match(editor, /if \(!desktop\) \{\s*return <select/)
    assert.match(editor, /media.matches && !ipad/)
    assert.match(editor, /<Listbox value=\{value\} onChange=\{onValueChange\}>/)
    assert.match(editor, /<ListboxOptions anchor=\{\{to: "bottom start", gap: 4, padding: 8\}\} modal=\{false\}/)
    assert.match(editor, /statusTouched: true/)
    assert.doesNotMatch(editor, /showPicker\(/)
})


test('family calendar shows all granted members and does not mount staff dialogs',()=>{
    const family=source('app/dashboard/family/[section]/page.tsx')
    assert.match(family,/<ScheduleWorkspace family\/>/)
    assert.match(page,/\/lessons\/family-calendar\//)
    assert.match(page,/const lessons=familyMode\?familyData.lessons:ordinaryLessons/)
    assert.doesNotMatch(page,/memberFilter|setMemberFilter|row.member_ids.includes\(filter\)/)
    assert.match(page,/!familyMode&&<><LessonBookingDialog/)
    assert.match(page,/if \(familyMode \|\| !deleteTarget\) return;/)
    assert.match(page,/familyMode\?familyLanes\(lessons\)/)
    for(const language of ['de','en'])assert.ok(JSON.parse(source('messages/'+language+'.json')).Schedule.allFamilyMembers)
})
