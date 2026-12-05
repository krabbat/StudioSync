import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync(new URL('../app/dashboard/billing/page.tsx', import.meta.url), 'utf8')

test('invoice date and month controls are width-constrained including empty end month', () => {
    const form = page.match(/<form id="create-invoice-form"[\s\S]*?<\/form>/)?.[0]
    assert.ok(form)
    const dates = [...form.matchAll(/<input\b[\s\S]*?\/>/g)].map(m => m[0]).filter(input => /type="(?:date|month)"/.test(input))
    assert.equal(dates.length, 3)
    for (const date of dates) {
        assert.match(date, /WebkitAppearance: "none"/)
        assert.match(date, /minWidth: 0, maxWidth: "100%", boxSizing: "border-box", minHeight: "3rem"/)
        assert.match(date, /w-full min-w-0 max-w-full box-border/)
    }
    assert.match(form, /id="invoice-service-to"[\s\S]*?disabled=\{!newInvoice.serviceMonth\}/)
})
