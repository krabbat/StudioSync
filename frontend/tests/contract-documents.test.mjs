import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const card = read('components/TeachingContractCard.tsx')
const docs = read('components/ContractDocumentsCard.tsx')
const pdf = read('components/ContractDocumentPreview.tsx')

test('contract adaptation date belongs to the existing saved contract form', () => {
    assert.match(card, /value=\{form\.contract_adjustment_date\}/)
    assert.match(card, /sm:col-span-2">\s*\{t\('contractAdjustmentDate'\)\}/)
    assert.match(card, /contract_adjustment_date: adjustment \|\| null/)
    assert.match(card, /<ContractDocumentsCard[\s\S]*?JSON\.stringify\(form\) !== JSON\.stringify\(toEditor\(contract, savedEnd\)\)/)
    assert.match(card, /!readOnly && !loading && !error && <ContractDocumentsCard/)
})
test('the same reviewed PDF is used for signatures and the saved archive is fetched from the server', () => {
    assert.match(docs, /crypto\.subtle\.digest\('SHA-256'/)
    assert.match(docs, /token: preview\.token, action: 'sign', received/)
    assert.match(docs, /setFiles\(await getArchivedFiles\(data\)\)/)
    assert.match(pdf, /index === pages\.length - 1/)
    assert.match(pdf, /setPointerCapture\(event\.pointerId\)/)
    assert.match(pdf, /touch-none cursor-crosshair/)
    assert.match(docs, /navigator\.share\(\{files: attachments/)
})
test('both interface languages include all contract document labels', () => {
    const keys = new Set([...docs.matchAll(/\bt\('([^']+)'/g), ...pdf.matchAll(/\bt\('([^']+)'/g)].map(x => x[1]))
    for (const key of ['new','documentation','amendment','customer','teacher','contract','withdrawal','terms','student','guardian','sentWithoutCopy','sent','shareAll']) keys.add(key)
    for (const lang of ['de','en']) {
        const messages = JSON.parse(read('messages/' + lang + '.json'))
        for (const key of keys) assert.ok(messages.ContractDocuments[key], lang + ' missing ' + key)
        assert.ok(messages.TeachingContract.contractAdjustmentDate)
        assert.ok(messages.TeachingContract.contractAdjustmentHint)
    }
})


test('contract preview and archive occupy the native full-screen top layer like DrawingPad', () => {
    assert.match(docs, /fullscreen = screen === 'preview' \|\| screen === 'archive'/)
    assert.match(docs, /dialog\.showModal\(\)/)
    assert.match(docs, /<dialog ref=\{fullRoot\}/)
    assert.match(docs, /fixed inset-0 m-0 h-\[100dvh\] max-h-none w-full/)
    assert.match(docs, /screen === 'prepare' && <Dialog open=\{true\}/)
    assert.match(docs, /<div ref=\{pdfScroll\}/)
    assert.match(pdf, /style=\{\{aspectRatio: page\.ratio\}\}/)
    assert.doesNotMatch(pdf, /max-w-\[740px\]/)
})


test('full screen uses one compact toolbar and signature-local reset controls', () => {
    assert.match(docs, /flex h-11 min-w-0 items-center/)
    assert.match(docs, /<select aria-label=\{t\('heading'\)\}/)
    assert.match(docs, /toolbarMenu === 'share'/)
    assert.match(pdf, /t\('clearSignature', \{role: label\}\)/)
    assert.doesNotMatch(docs, /clearSignature/)
})



test('signature ink captures Pencil and suppresses native gestures locally', () => {
    assert.match(pdf, /event\.pointerType === 'pen'/)
    assert.doesNotMatch(pdf, /!event\.isPrimary/)
    assert.match(pdf, /getCoalescedEvents\?\./)
    assert.match(pdf, /touchstart', prevent, \{passive: false\}/)
    assert.match(pdf, /WebkitTouchCallout: 'none'/)
    assert.match(pdf, /history\.current\.pop\(\)/)
    assert.match(pdf, /putImageData\(previous\.pixels, 0, 0\)/)
    assert.match(pdf, /t\('undoSignature', \{role: label\}\)/)
    assert.match(pdf, /bottom-full right-0/)
})


test('signed archive has a dedicated direct mail button and reports missing Sent copies', () => {
    assert.match(docs, /signedMode && <Button type="button" size="sm"/)
    assert.match(docs, /t\('sendAll'\)/)
    assert.match(docs, /email: archive\.email, locale:/)
    assert.match(docs, /sendLock\.current = true/)
    assert.match(docs, /setMailResult\(data\.copies_failed \? 'copyFailed' : 'sent'\)/)
    assert.match(docs, /mailResult === 'copyFailed'/)
    assert.match(docs, /t\('sentWithoutCopy'\)/)
    assert.doesNotMatch(docs, /setEmail\(/)
})


test('signature controls use matching theme foreground and background with distinct icons without visible labels', () => {
    assert.match(pdf, /import \{ Button \} from '@\/components\/ui\/button'/)
    assert.match(pdf, /bg-secondary text-secondary-foreground/)
    assert.match(pdf, /<Undo2 size=\{17\}/)
    assert.match(pdf, /<Trash2 size=\{17\}/)
    assert.doesNotMatch(pdf, /undoSignatureShort|clearSignatureShort/)
    assert.match(pdf, /aria-label=\{t\('clearSignature', \{role: label\}\)\}/)
    assert.match(pdf, /aria-label=\{t\('undoSignature', \{role: label\}\)\}/)
    assert.doesNotMatch(pdf, /bg-white text-\[#172237\]/)
})


test('signature button conditional closes before the outer pad', () => {
    assert.match(pdf, /\{!disabled && <div className="absolute bottom-full[\s\S]*?<\/Button>\s*<\/div>\}\s*<\/div>\s*\}/)
})
