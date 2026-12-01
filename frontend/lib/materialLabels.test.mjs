import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { possessiveName } from './materialLabels.mjs'

test('personal material labels use the selected language and German genitive endings', () => {
    assert.equal(possessiveName(' Emma ', 'de'), 'Emmas')
    assert.equal(possessiveName('Felix', 'de-DE'), 'Felix’')
    assert.equal(possessiveName('Ines', 'de'), 'Ines’')
    assert.equal(possessiveName('Alice', 'de'), 'Alice’')
    assert.equal(possessiveName('Emma', 'en'), 'Emma’s')
    assert.equal(possessiveName('James', 'en'), 'James’s')
})

test('the material catalog has the same German and English keys and arguments', async () => {
    const read = async locale => JSON.parse(await readFile(new URL('../messages/' + locale + '.json', import.meta.url), 'utf8')).Resources
    const [de, en] = await Promise.all([read('de'), read('en')])
    assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort())
    const argumentsIn = message => [...new Set(
        [...message.matchAll(/\{([a-z][A-Za-z]*)\s*[,}]/g)].map(match => match[1])
    )].sort()
    for (const key of Object.keys(de)) assert.deepEqual(argumentsIn(de[key]), argumentsIn(en[key]), key)
})
