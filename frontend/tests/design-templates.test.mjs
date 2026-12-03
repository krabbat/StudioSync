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
