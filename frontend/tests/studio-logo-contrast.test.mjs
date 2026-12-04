import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseLogoVariant, logoSourceRect, recolorNeutralInk, CUSTOM_DARK_INK, CUSTOM_LIGHT_INK } from '../lib/studioLogoContrast.mjs'

const pixel = v => new Uint8ClampedArray([v, v, v, 255])
test('bright cover selects dark ink, dark cover selects light ink', () => {
    assert.equal(chooseLogoVariant(pixel(255)), 'normal')
    assert.equal(chooseLogoVariant(pixel(230)), 'normal')
    assert.equal(chooseLogoVariant(pixel(30)), 'inverted')
    assert.equal(chooseLogoVariant(pixel(0)), 'inverted')
    assert.equal(chooseLogoVariant(new Uint8ClampedArray()), 'inverted')
})
test('resting black overlay is included in contrast calculation', () => {
    assert.equal(chooseLogoVariant(pixel(155), 0), 'normal')
    assert.equal(chooseLogoVariant(pixel(155), 0.3), 'inverted')
})
test('cover crop maps logo into the visible source rather than the entire photo', () => {
    assert.deepEqual(logoSourceRect(2000, 1000, {width:1000,height:250}, {x:24,y:24,width:250,height:75}), {x:48,y:298,width:500,height:150})
    assert.deepEqual(logoSourceRect(2000, 1000, {width:500,height:500}, {x:24,y:24,width:200,height:60}), {x:548,y:48,width:400,height:120})
    assert.equal(logoSourceRect(0, 0, {width:500,height:500}, {x:0,y:0,width:200,height:60}), null)
})

test('uploaded transparent artwork retains colored ink, original alpha and pixel count', () => {
    const source = new Uint8ClampedArray([185,184,184,255, 60,60,60,95, 220,15,20,255, 0,0,0,0])
    for (const target of [CUSTOM_DARK_INK, CUSTOM_LIGHT_INK]) {
        assert.deepEqual(Array.from(recolorNeutralInk(source, target)), [
            target,target,target,255, target,target,target,95, 220,15,20,255, 0,0,0,0
        ])
    }
    assert.equal(source[0],185)
    assert.equal(recolorNeutralInk(new Uint8ClampedArray([185,185,185,255]), 25), null)
})
test('custom logo variants use stronger dark and light ink for contrast selection', () => {
    assert.equal(chooseLogoVariant(pixel(240),0.3,CUSTOM_DARK_INK,CUSTOM_LIGHT_INK),'normal')
    assert.equal(chooseLogoVariant(pixel(30),0.3,CUSTOM_DARK_INK,CUSTOM_LIGHT_INK),'inverted')
})
