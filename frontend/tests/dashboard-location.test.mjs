import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const javascript = ts.transpileModule(source('lib/dashboardLocation.ts'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText
const { dashboardLocationKeys } = await import('data:text/javascript;base64,' + Buffer.from(javascript).toString('base64'))

test('dashboard titles match routes and role, including trailing slashes', () => {
    assert.deepEqual(dashboardLocationKeys('/dashboard/', false), ['Sidebar.dashboard'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/resources', false), ['Sidebar.resources', 'Resources.resourcesLibrary'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/students/example', false), ['Sidebar.students', 'StudentProfile.profileAccess'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/students/example/edit', false), ['Sidebar.students', 'StudentProfile.updateProfile'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/goals', false), ['Sidebar.lessonBoard'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/teaching-concept/overview', false), ['Sidebar.lessonBoard'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/goals', true), ['Sidebar.lessonNotebook'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/settings/api-keys/', false), ['Sidebar.settings', 'SettingsHub.sectionApiKeys'])
    assert.deepEqual(dashboardLocationKeys('/dashboard/schedule', false), ['Sidebar.schedule'])
})

test('dashboard title translation keys exist in German and English', () => {
    const keys = [...source('lib/dashboardLocation.ts').matchAll(/'((?:Sidebar|DashboardLocation|StudentProfile|SettingsHub|Resources|FamilyAccess)\.[A-Za-z]+)'/g)].map(match => match[1])
    for (const language of ['de', 'en']) {
        const messages = JSON.parse(source('messages/' + language + '.json'))
        for (const key of keys) {
            const [namespace, name] = key.split('.')
            assert.equal(typeof messages[namespace]?.[name], 'string', language + ': ' + key)
        }
    }
})

test('material manager reports its active view, calendar layers are isolated', () => {
    assert.match(source('app/dashboard/resources/page.tsx'), /useDashboardSubsection\(admin && showManager/)
    assert.match(source('app/dashboard/schedule/page.tsx'), /schedule-scroll-area flex-1 min-h-0 min-w-0 relative isolate/)
    assert.match(source('components/DashboardHeader.tsx'), /className="sticky top-0 z-40"/)
})
