import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import ts from 'typescript'

function loadModule(path, dependencies = {}) {
    const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const exports = {}
    new Function('exports', 'require', outputText)(exports, name => {
        assert.ok(Object.hasOwn(dependencies, name), name)
        return dependencies[name]
    })
    return exports
}

const colors = loadModule('lib/colors.ts')
const { standardPalette, contrastRatio, contrastingText, designVariables } = loadModule('lib/designTemplates.ts', { './colors': colors })

test('standard palettes have distinct opaque shell colors and readable text roles', () => {
    const pairs = [
        ['page', 'text'], ['page', 'secondaryText'], ['surface', 'surfaceText'],
        ['raised', 'raisedText'], ['raised', 'secondaryText'], ['selection', 'selectionText'],
        ['header', 'headerText'], ['header', 'headerIcon'], ['navigation', 'navigationText'],
        ['navigation', 'navigationActive'], ['navigationHighlight', 'navigationActive'],
        ['surface', 'success'], ['surface', 'warning'], ['surface', 'error'], ['surface', 'information'],
    ]

    for (const mode of ['light', 'dark']) {
        const palette = standardPalette(mode)
        for (const [background, foreground] of pairs) {
            assert.ok(contrastRatio(palette[background], palette[foreground]) >= 4.5, `${mode} ${background}/${foreground}`)
        }
        const vars = designVariables(palette, mode)
        assert.match(vars['--dashboard-header-background'], /^#[0-9a-f]{6}$/i)
        assert.equal(vars['--dashboard-header-background'], palette.header)
    }
    assert.notEqual(standardPalette('light').header, standardPalette('dark').header)
})

test('all legacy accent presets keep their primary color and get readable button text', () => {
    for (const mode of ['light', 'dark']) {
        for (const [key, { primary }] of Object.entries(colors.colorSchemes)) {
            const palette = standardPalette(mode, key)
            assert.equal(palette.primary, primary)
            assert.ok(contrastRatio(primary, contrastingText(primary)) >= 4.5)
            assert.ok(contrastRatio(designVariables(palette, mode)['--color-primary-hover'], contrastingText(primary)) >= 4.5)
        }
    }
})

test('saved design data is normalized and incomplete colors fall back to their template', () => {
    const templates = loadModule('lib/designTemplates.ts', { './colors': colors })
    const { readDesignPreferences } = loadModule('lib/designPreferences.ts', { './designTemplates': templates })
    const id = 'c1bafc67-1943-48ca-83ca-eba66a5ede72'
    const parsed = readDesignPreferences({
        revision: 3,
        active_id: id,
        templates: [{ id, name: 'Test', base: 'dark', colors: { header: '#ABCDEF', primary: 'var(--bad)' }, layout: { spacing: 'compact' } }],
    })
    assert.equal(parsed.active_id, id)
    assert.equal(parsed.revision, 3)
    assert.equal(parsed.templates[0].colors.header, '#ABCDEF')
    assert.equal(parsed.templates[0].colors.primary, standardPalette('dark').primary)
    assert.equal(parsed.templates[0].layout.spacing, 'compact')
    assert.equal(parsed.templates[0].layout.radius, 'medium')
    assert.equal(readDesignPreferences({ active_id: 'missing' }).active_id, null)
})

test('personal palettes report WCAG thresholds and propose valid replacements', () => {
    const { designContrastIssues } = loadModule('lib/designTemplates.ts', { './colors': colors })
    const palette = { ...standardPalette('light'), text: '#ffffff', headerIcon: '#fffefe' }
    const issues = designContrastIssues(palette, 'light')
    assert.deepEqual(issues.filter(issue => issue.foreground === 'text').map(issue => issue.minimum), [4.5, 3])
    for (const { foreground, background, minimum, suggested } of issues) {
        if (foreground === 'text' || foreground === 'headerIcon') {
            assert.ok(contrastRatio(suggested, palette[background]) >= minimum)
        }
    }
})

test('the design editor ships the same keys in German and English', () => {
    const read = locale => JSON.parse(readFileSync(new URL('../messages/' + locale + '.json', import.meta.url))).DesignEditor
    function keys(value) {
        return Object.keys(value).sort().flatMap(key => typeof value[key] === 'string'
            ? key : keys(value[key]).map(child => key + '.' + child))
    }
    assert.deepEqual(keys(read('de')), keys(read('en')))
    assert.deepEqual(Object.keys(read('de').colors).sort(), Object.keys(standardPalette('light')).sort())
})

test('template geometry stays out of the protected app shell and media area', () => {
    const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    const shell = source('app/dashboard/layout.tsx')
    const stylesheet = source('app/globals.css')
    assert.match(shell, /dashboard-shell flex h-\[100dvh\] w-full overflow-hidden/)
    assert.match(shell, /dashboard-main min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto/)
    assert.match(shell, /dashboard-mail-main min-h-0 min-w-0 flex-1 overflow-hidden/)
    assert.match(source('components/DashboardHeader.tsx'), /className="sticky top-0 z-40"/)
    assert.match(stylesheet, /\.studiosync-sidebar \{\s*position: fixed;\s*z-index: 101;/)
    assert.match(stylesheet, /--dashboard-sidebar-rail-width: 60px;/)
    assert.match(stylesheet, /--dashboard-sidebar-expanded-width: 254px;/)
    assert.match(source('app/layout.tsx'), /width: 'device-width',\s*initialScale: 1,\s*maximumScale: 1,\s*userScalable: false/)
    const pdf = source('app/dashboard/resources/MaterialPdfViewer.tsx')
    assert.match(pdf, /data-pdf-page=\{page\} className="[^"]*bg-white"/)
    assert.match(pdf, /className="pointer-events-none[^"]*bg-white"/)
    assert.equal((source('app/dashboard/resources/MaterialPractice.tsx').match(/<MaterialAudioPlayer\b/g) || []).length, 1)
})


test('workspace shadow, radius, density and pixel text sizes respond to the active template', () => {
    const { designLayoutVariables, standardLayout } = loadModule('lib/designTemplates.ts', { './colors': colors })
    for (const mode of ['light', 'dark']) {
        const flat = designLayoutVariables({ ...standardLayout, shadow: 'none', radius: 'low', spacing: 'compact', fontSize: 'small' }, mode)
        const raised = designLayoutVariables({ ...standardLayout, shadow: 'strong', radius: 'high', spacing: 'spacious', fontSize: 'large' }, mode)
        for (const key of ['--design-shadow', '--design-shadow-raised', '--design-shadow-inset']) {
            assert.match(flat[key], /\/ 0\)/)
            assert.notEqual(flat[key], raised[key])
        }
        for (const key of ['--design-panel-radius', '--design-control-radius', '--design-density', '--design-type-scale']) {
            assert.notEqual(flat[key], raised[key])
        }
        const values = designVariables(standardPalette(mode), mode)
        for (const name of ['violet', 'teal', 'rose', 'pink', 'cyan']) {
            assert.ok(values['--design-category-' + name])
            assert.ok(values['--design-category-' + name + '-soft'])
        }
    }
    const config = readFileSync(new URL('../tailwind.config.js', import.meta.url), 'utf8')
    assert.match(config, /padding: densitySpacing/)
    assert.match(config, /gap: densitySpacing/)
    assert.match(config, /--design-utility-type-scale/)
    assert.match(config, /design-shadow-inset/)
})

test('critical profile, mail and file manager surfaces do not bypass the template', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    const profile = read('app/dashboard/students/[id]/page.tsx')
    assert.doesNotMatch(profile, /shadow-(?:gray|amber|emerald)-|shadow-(?:xl|2xl|lg)\b|rounded-\[\d+(?:\.\d+)?rem\]|bg-gray-900/)
    assert.match(profile, /workspace-panel p-design-6/)
    assert.match(profile, /bg-card rounded-design-panel border border-border shadow-design-raised/)
    const mail = read('app/dashboard/messages/mail.css')
    assert.doesNotMatch(mail, /font-size:\s*\d+px;|box-shadow:\s*0 16px|border-radius:\s*\d+px;/)
    assert.match(mail, /box-shadow: var\(--mail-dialog-shadow\)/)
    assert.match(mail, /var\(--design-type-scale, 1\)/)
    assert.match(mail, /var\(--design-density, 1\)/)
    const pane = read('app/dashboard/resources/MaterialPane.tsx')
    assert.doesNotMatch(pane, /(?:border|ring)-blue-600/)
    assert.match(pane, /rounded-design-control/)
    assert.match(pane, /ring-information/)
    assert.match(read('app/dashboard/resources/MaterialPopup.tsx'), /workspace-popup/)
    assert.match(read('app/globals.css'), /:not\(\[data-pdf-page\], \[data-pdf-page\] \*\)/)
})


test('mail list and reader are real template panels in both roles', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const file of ['components/mail/MailWorkspace.tsx', 'components/mail/StudentMailWorkspace.tsx']) {
        const source = read(file)
        assert.match(source, /className="mail-list-pane workspace-panel"/)
        assert.match(source, /className="mail-reader-pane workspace-panel"/)
    }
    const mail = read('app/dashboard/messages/mail.css')
    assert.match(mail, /grid-template-columns: minmax\(var\(--mail-min-list-width\), var\(--mail-list-width\)\) var\(--mail-pane-gap\)/)
    assert.match(mail, /\.mail-divider \{[^}]*touch-action: none;[^}]*background: transparent;/)
    assert.doesNotMatch(mail, /\.mail-list-pane \{[^}]*border-right:/)
    assert.match(read('app/globals.css'), /\.dashboard-mail-main \{\s*padding: var\(--dashboard-content-gap\)/)
    const admin = read('components/mail/MailWorkspace.tsx')
    assert.match(admin, /onPointerMove=/)
    assert.match(admin, /aria-orientation="vertical"/)
    assert.match(read('components/mail/StudentMailWorkspace.tsx'), /mail-student-workspace/)
})


test('billing and both payment reconciliation subtabs use consistent technical form styling', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const file of ['BillingAutomationSettings', 'PaymentReconciliationSettings', 'BankReconciliationSettings', 'PaymentReconciliationResults', 'ReconciliationRulesSettings']) {
        const source = read('components/' + file + '.tsx')
        assert.match(source, /technical-form-group/)
        assert.match(source, /technical-field/)
        assert.match(source, /technical-action-primary/)
        assert.doesNotMatch(source, /const field\s*=\s*'[^']*border-input/)
    }
    const styles = read('app/globals.css')
    assert.match(styles, /\.technical-form-group \{[^}]*rounded-design-control bg-muted/)
    assert.match(styles, /\.technical-field \{[^}]*min-w-0 max-w-full[^}]*min-inline-size: 0/)
    assert.match(styles, /\.technical-action-primary \{[^}]*bg-primary text-primary-foreground/)
    assert.match(styles, /\.technical-action-secondary \{[^}]*bg-information-soft text-information/)
})


test('profile, security and studio settings share technical form styles', () => {
    const source = readFileSync(new URL('../app/dashboard/settings/general/page.tsx', import.meta.url), 'utf8')
    for (const [start, end] of [['Profile Tab', 'Security Tab'], ['Security Tab', 'Studio Tab'], ['Studio Tab', 'Communication Tab']]) {
        const tab = source.slice(source.indexOf('{/* ' + start + ' */}'), source.indexOf('{/* ' + end + ' */}'))
        assert.match(tab, /technical-form-group/)
        assert.match(tab, /technical-field/)
        assert.match(tab, /technical-action-primary/)
        assert.doesNotMatch(tab, /w-full px-3 py-2 border border-border rounded-design-control/)
    }
    for (const name of ['TwoFactorSettings', 'HomeAssistantConnectionSettings', 'ICloudCalendarSettings']) {
        const component = readFileSync(new URL('../components/' + name + '.tsx', import.meta.url), 'utf8')
        assert.match(component, /technical-form-group/)
        assert.match(component, /technical-field/)
    }
})


test('student account editing and creation use the same template form groups', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const file of [
        'app/dashboard/students/[id]/edit/page.tsx',
        'app/dashboard/students/add/page.tsx',
        'app/dashboard/my-account/page.tsx',
        'components/StudentPersonalFields.tsx',
        'components/TeachingContractCard.tsx',
        'components/StudentLessonAccountCard.tsx',
        'components/StudentBillingDetailsCard.tsx',
    ]) {
        const source = read(file)
        assert.match(source, /technical-form-group/, file)
        assert.match(source, /technical-field\b/, file)
        assert.doesNotMatch(source, /bg-muted border-transparent[^"\n]*rounded-design-group/, file)
    }
    const tabs = read('components/StudentAccountTabs.tsx')
    assert.match(tabs, /workspace-filter-group/)
    assert.match(tabs, /aria-pressed=\{section === id\}/)
})

test('booking and management editors use shared template form controls', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const file of [
        'components/LessonBookingDialog.tsx',
        'components/LessonDeleteDialog.tsx',
        'app/dashboard/billing/page.tsx',
        'app/dashboard/studios/page.tsx',
        'app/dashboard/teachers/page.tsx',
        'app/dashboard/users/page.tsx',
        'app/dashboard/inventory/page.tsx',
        'app/dashboard/kanban/page.tsx',
        'app/dashboard/projects/page.tsx',
    ]) {
        const source = read(file)
        assert.match(source, /technical-form-group/, file)
        assert.match(source, /technical-field\b/, file)
        assert.doesNotMatch(source, /bg-muted border-transparent[^"\n]*rounded-design-group/, file)
    }
    for (const file of ['app/dashboard/schedule/page.tsx','app/dashboard/lessons/page.tsx']) {
        assert.match(read(file), /<LessonBookingDialog\s/, file)
    }
})
