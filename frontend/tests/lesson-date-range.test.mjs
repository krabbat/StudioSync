import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const javascript = ts.transpileModule(source('lib/lessonDateRange.ts'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText.replace(/from ['"]date-fns-tz['"]/, 'from ' + JSON.stringify(import.meta.resolve('date-fns-tz')))
const { currentLessonWeek, orderedRange, lessonRangeParams, calendarDays, shiftMonth } = await import('data:text/javascript;base64,' + Buffer.from(javascript).toString('base64'))

test('current week starts Monday and ends Sunday in Berlin, including across New Year', () => {
    assert.deepEqual(currentLessonWeek(new Date('2026-12-03T00:00:00Z')), { start: '2026-11-30', end: '2026-12-06' })
    assert.deepEqual(currentLessonWeek(new Date('2026-12-27T23:30:00Z')), { start: '2026-12-28', end: '2027-01-03' })
})

test('custom ranges support one day, reversed taps and month boundaries', () => {
    assert.deepEqual(orderedRange('2026-12-03', '2026-12-03'), { start: '2026-12-03', end: '2026-12-03' })
    assert.deepEqual(orderedRange('2027-01-02', '2026-12-29'), { start: '2026-12-29', end: '2027-01-02' })
    assert.equal(shiftMonth('2026-12-01', 1), '2027-01-01')
    assert.equal(calendarDays('2026-12-01')[0], '2026-11-30')
    assert.equal(calendarDays('2026-12-01').length, 42)
})

test('day boundaries include every start on the final day and respect DST', () => {
    assert.deepEqual(lessonRangeParams({ start: '2026-03-29', end: '2026-03-29' }),
        { start_date: '2026-03-28T23:00:00.000Z', start_before: '2026-03-29T22:00:00.000Z' })
    assert.deepEqual(lessonRangeParams({ start: '2026-10-25', end: '2026-10-25' }),
        { start_date: '2026-10-24T22:00:00.000Z', start_before: '2026-10-25T23:00:00.000Z' })
})

test('range and scope controls stay in the existing lesson filter surface', () => {
    const page = source('components/LessonsWorkspace.tsx')
    assert.match(page, /useLessonDateRange\(dateRange,familyMode,currentUser\?\.id/)
    assert.match(page, /<LessonScopeControl/)
    assert.match(page, /setDateRange\(currentLessonWeek\(\)\)/)
    assert.match(page, /<LessonRangePicker/)
    assert.doesNotMatch(page, /isWithinInterval/)
    const scope = source('components/LessonScopeControl.tsx')
    assert.match(scope, /onClick=\{\(\)=>setExpanded\(old=>!old\)\}/)
    assert.match(scope, /choices.map\(choice=>/)
    assert.match(scope, /onChange\(choice.value\);setExpanded\(false\)/)
    assert.doesNotMatch(scope, /holdTimer|clickTimer|onPointerDown=/)
    assert.match(scope, /absolute left-0 top-full/)
    assert.match(page, /lesson.teacher === currentTeacherId/)
    assert.match(page, /lg:flex-nowrap/)
    for (const language of ['de', 'en']) {
        const messages = JSON.parse(source('messages/' + language + '.json')).Lessons
        for (const key of ['dateRange', 'chooseRangeStart', 'chooseRangeEnd', 'previousMonth', 'nextMonth', 'thisWeek', 'scopeHint', 'rangeLoadFailed']) assert.ok(messages[key], language + ': ' + key)
    }
})


test('family overview uses the same scoped appointment source as the calendar without a member selector', () => {
    const page=source('components/LessonsWorkspace.tsx')
    const route=source('app/dashboard/family/[section]/page.tsx')
    const hook=source('hooks/useLessonDateRange.ts')
    assert.match(route,/<LessonsWorkspace family\/>/)
    assert.match(hook,/api.get\('\/lessons\/family-calendar\/'/)
    assert.match(hook,/shiftDay\(rangeEnd,1\)/)
    assert.match(hook,/shiftDay\(start,62\)/)
    assert.match(hook,/rows.set\(row.id,row\)/)
    assert.match(page,/!familyMode&&<LessonScopeControl/)
    assert.match(page,/!familyMode&&<><LessonBookingDialog/)
    assert.doesNotMatch(page,/memberFilter|setMemberFilter/)
    assert.match(page,/family_participants.map\(p=>p.status\)/)
})
