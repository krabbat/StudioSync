import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const roots = ['app', 'components', 'hooks', 'contexts', 'lib']
const patterns = {
    legacyShadow: /(?<![\w-])shadow-(?:2xl|xl|lg|md|sm|inner|\[[^\]\n]+\]|(?:gray|slate|amber|emerald|primary|black|white|orange|blue|red|neutral|zinc|indigo)-[\w/]+)(?![\w-])/,
    legacyRadius: /(?<![\w-])rounded-(?:\d?xl|\[\d+(?:\.\d+)?(?:px|rem)\])(?![\w-])/,
    legacyPalette: /(?<![\w-])(?:bg|text|border|ring|from|via|to|divide|accent|fill|stroke|outline)-(?:gray|slate|neutral|zinc|stone|amber|orange|emerald|green|red|blue|indigo|purple|yellow|rose|pink|cyan|sky|violet|teal|lime|fuchsia)-\d{2,3}(?:\/\d+)?|(?:bg|text|border|ring|from|via|to|accent)-\[#[\da-fA-F]+\]/,
    fixedText: /(?<![\w-])text-\[\d+(?:\.\d+)?px\]|font-size:\s*\d+px;|fontSize:\s*['"]\d+px/,
    inlineDesign: /boxShadow:|borderRadius:|#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border)-(?:white|black)(?:\/\d+)?\b/,
}
const files = []
function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.(tsx?|css|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(path)
    }
}
for (const name of roots) walk(join(root, name))
const results = []
for (const file of files.sort()) {
    const name = relative(root, file).replaceAll('\\', '/')
    // Public branding, centralized palette definitions, native media/paper and
    // functional geometry are reported too, not silently counted as violations.
    const scope = name.startsWith('app/dashboard/') || name.startsWith('components/') && !/^components\/(setup\/|Navigation|Footer)/.test(name) || name.startsWith('hooks/')
        ? 'workspace-review' : 'central-or-public-review'
    for (const [index, line] of readFileSync(file, 'utf8').split('\n').entries()) {
        const rules = Object.entries(patterns).filter(([, pattern]) => pattern.test(line)).map(([rule]) => rule)
        if (rules.length) results.push({ file: name, line: index + 1, scope, rules, source: line.trim() })
    }
}
console.log(JSON.stringify({ filesScanned: files.length, candidateLines: results.length, results }, null, 2))
