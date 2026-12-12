import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('staff landing route does not mount dashboard metrics', () => {
    const entry = read('app/dashboard/page.tsx')
    assert.match(entry, /currentUser.role === 'admin' \|\| currentUser.role === 'teacher'/)
    assert.match(entry, /'\/dashboard\/studios'/)
    assert.match(entry, /'\/dashboard\/overview'/)
    assert.doesNotMatch(entry, /useDashboardStats|useDashboardAnalytics/)
    assert.match(read('app/dashboard/overview/page.tsx'), /useDashboardStats/)
})

test('studio precedes the overview in sidebar navigation', () => {
    const side = read('components/Sidebar.tsx')
    assert.ok(side.indexOf("href: '/dashboard/studios'") < side.indexOf("href: '/dashboard/overview'"))
    assert.match(read('lib/dashboardLocation.ts'), /overview: 'Sidebar.dashboard'/)
})

test('studio uses the original artwork and has no financial summary', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    assert.match(studio, /h-64 md:h-80/)
    assert.match(studio, /musart-logo-dark.svg/)
    assert.doesNotMatch(studio, /studioCommand|identityTheme|useDashboardStats/)
    const original = read('public/branding/musart-logo.svg').match(/data:image\/png;base64,([^"]+)/)?.[1]
    const dark = read('public/branding/musart-logo-dark.svg').match(/data:image\/png;base64,([^"]+)/)?.[1]
    assert.ok(original)
    assert.equal(dark, original)
})

test('all hero corners share the same inset and logo can be replaced independently', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    assert.match(studio, /style=\{\{ inset: '24px' \}\}/)
    assert.match(studio, /settings\?\.hero_logo_url/)
    assert.match(studio, /uploadData\.append\('hero_logo'/)
    assert.match(studio, /t\('changeHeroLogo'\)/)
    assert.match(studio, /min-h-full/)
    assert.doesNotMatch(studio, /uploadData\.append\('logo',/)
    for (const language of ['de', 'en']) assert.ok(JSON.parse(read('messages/' + language + '.json')).Studios.changeHeroLogo)
})

test('studio actions sit outside the hero and use standard buttons and the panel inset', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    const actions = studio.slice(studio.indexOf('{/* Studio actions outside the hero'), studio.indexOf('{/* All organizational information'))
    assert.ok(actions.includes("paddingInline: '24px'"))
    assert.match(actions, /justify-end/)
    assert.equal((actions.match(/variant="outline"/g) || []).length, 2)
    assert.ok(actions.includes("t('changeHeroLogo')"))
    assert.ok(actions.includes("t('configureStudio')"))
    assert.doesNotMatch(studio.slice(0, studio.indexOf('{/* Studio actions outside the hero')), /t\('changeHeroLogo'\)|t\('configureStudio'\)/)
    assert.equal(JSON.parse(read('messages/de.json')).Studios.lessonDefault, 'Unterrichtsdauer')
    assert.equal(JSON.parse(read('messages/en.json')).Studios.lessonDefault, 'Lesson Duration')
})

test('overview loads without the legacy fixed dashboard skeleton', () => {
    const overview = read('app/dashboard/overview/page.tsx')
    assert.doesNotMatch(overview, /DashboardSkeleton/)
    assert.match(overview, /if \(loading \|\| \(!error && stats && currentUser\?\.role === "admin" && analyticsLoading\)\)/)
    assert.match(overview, /role="status" aria-busy="true"/)
    assert.match(overview, /t\("loadingDashboard"\)/)
    assert.doesNotMatch(overview, /slide-in-from-bottom-4/)
    for (const language of ['de', 'en']) assert.ok(JSON.parse(read('messages/' + language + '.json')).Dashboard.loadingDashboard)
})

test('student studio covers use an independent authenticated upload and private image', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    assert.match(studio, /currentUser\?\.role === 'student' \? currentUser.personal_studio_cover/)
    assert.match(studio, /api.patch\('\/core\/users\/personal-studio-cover\/'/)
    assert.match(studio, /<PrivateImage key=\{personalCover\} src=\{personalCover\}/)
    assert.match(studio, /api.patch\('\/core\/studios\/current\/'/)
    for (const language of ['de', 'en']) assert.ok(JSON.parse(read('messages/' + language + '.json')).Studios.changePersonalCover)
})

test('studio selects bundled normal or inverted artwork from the actual cover crop', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    assert.match(studio, /logoVariant === 'normal' \? '\/branding\/musart-logo.svg' : '\/branding\/musart-logo-dark.svg'/)
    assert.match(studio, /const autoLogo = isMusart\b/)
    assert.match(studio, /autoLogo && variants \? variants\[logoVariant\] : customLogo/)
    assert.match(studio, /recolorNeutralInk\(original.data, target\)/)
    assert.match(studio, /heroLogo.startsWith\('blob:'\)/)
    assert.match(studio, /logoSourceRect\(image.naturalWidth, image.naturalHeight/)
    assert.match(studio, /getImageData\(/)
    assert.match(studio, /new ResizeObserver\(updateLogoContrast\)/)
    assert.match(studio, /data-hero-cover="personal"/)
})

test('studio describes the appointment cancellation notice, not contract termination', () => {
    const studio = read('app/dashboard/studios/page.tsx')
    assert.match(studio, /t\('noticePeriod'\)/)
    assert.match(studio, /cancellation_notice_period/)
    assert.equal(JSON.parse(read('messages/de.json')).Studios.noticePeriod, 'Absagefrist')
    assert.equal(JSON.parse(read('messages/en.json')).Studios.noticePeriod, 'Cancellation Notice')
})
