import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const account = read('components/StudentLessonAccountCard.tsx')

test('quota and delivered correction use aligned fields and buttons', () => {
    assert.match(account, /lg:grid-cols-2 gap-4 items-stretch/)
    for (const action of ['saveQuota', 'saveTaughtTotal']) {
        const form = account.split('<form onSubmit={' + action + '}')[1]?.split('</form>')[0]
        assert.ok(form)
        assert.match(form, /flex min-w-0 flex-col gap-3/)
        assert.match(form, /min-h-6 items-center/)
        assert.match(form, /mt-auto self-start rounded-design-control/)
    }
    assert.match(account, /<details className="relative shrink-0">[\s\S]*?<Info size=\{17\}[\s\S]*?absolute right-0 top-full[\s\S]*?t\('taughtTotalHint'\)/)
    assert.doesNotMatch(account, /<p className="text-xs text-muted-foreground">\{t\('taughtTotalHint'\)\}<\/p>/)
    for (const lang of ['de', 'en']) assert.ok(JSON.parse(read('messages/' + lang + '.json')).LessonAccount.taughtTotalHint)
})
