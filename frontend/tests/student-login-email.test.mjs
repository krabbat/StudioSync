import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8')
test('enabled student login email can be changed without requiring a password', () => {
    const page = read('app/dashboard/students/[id]/page.tsx')
    assert.match(page, /student.login_enabled && <Button[^\n]+/)
    assert.match(page, /set-login-email\/\x60, \{login_email: loginEmail\}/)
    assert.match(page, /editingLogin === 'password' && <>/)
    assert.match(page, /editingLogin === 'email' && <Button/)
    assert.match(page, /onClick=\{saveLoginEmail\}/)
    for (const lang of ['de','en']) {
        const t = JSON.parse(read('messages/'+lang+'.json')).StudentProfile
        for (const key of ['changeLoginEmail','saveLoginEmail','loginEmailSaved','loginEmailSaveFailed']) assert.ok(t[key])
    }
})
