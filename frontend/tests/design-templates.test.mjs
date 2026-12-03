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
