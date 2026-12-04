/** Relative luminance of an sRGB channel, as used for contrast ratios. */
function linear(channel) {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/**
 * Select the better contrast for the neutral ink of the two supplied MUSart
 * assets. Evaluate the visible image after the hero's black overlay.
 * @param {Uint8ClampedArray} pixels RGBA pixels sampled behind the logo
 * @param {number} shade resting opacity of the black hero overlay
 * @param {number} darkValue neutral ink channel in the normal variant
 * @param {number} lightValue neutral ink channel in the inverted variant
 * @returns {'normal' | 'inverted'}
 */
export function chooseLogoVariant(pixels, shade = 0.3, darkValue = 53, lightValue = 185) {
    if (pixels.length < 4) return 'inverted'
    const darkInk = linear(darkValue)
    const lightInk = linear(lightValue)
    const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    let score = 0
    for (let i = 0; i + 3 < pixels.length; i += 4) {
        const luminance = 0.2126 * linear(pixels[i] * (1 - shade))
            + 0.7152 * linear(pixels[i + 1] * (1 - shade))
            + 0.0722 * linear(pixels[i + 2] * (1 - shade))
        score += Math.log(contrast(luminance, darkInk)) - Math.log(contrast(luminance, lightInk))
    }
    return score > 0 ? 'normal' : 'inverted'
}

/**
 * Map the logo's visible rectangle to the source pixels of a centered,
 * object-fit: cover image. All display geometry uses CSS pixels.
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {{width:number,height:number}} hero
 * @param {{x:number,y:number,width:number,height:number}} logo
 */
export function logoSourceRect(imageWidth, imageHeight, hero, logo) {
    if (![imageWidth, imageHeight, hero.width, hero.height, logo.width, logo.height].every(n => Number.isFinite(n) && n > 0)) return null
    const scale = Math.max(hero.width / imageWidth, hero.height / imageHeight)
    const offsetX = (imageWidth * scale - hero.width) / 2
    const offsetY = (imageHeight * scale - hero.height) / 2
    const x = Math.max(0, (logo.x + offsetX) / scale)
    const y = Math.max(0, (logo.y + offsetY) / scale)
    const right = Math.min(imageWidth, (logo.x + logo.width + offsetX) / scale)
    const bottom = Math.min(imageHeight, (logo.y + logo.height + offsetY) / scale)
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null
}

export const CUSTOM_DARK_INK = 25
export const CUSTOM_LIGHT_INK = 235

/**
 * Recolor only neutral ink in transparent MUSart artwork. Preserve opacity,
 * dimensions, fully chromatic pixels (including the red wordmark), and edges.
 * Refuse opaque artwork instead of recoloring its background.
 * @param {Uint8ClampedArray} pixels
 * @param {number} target
 * @returns {Uint8ClampedArray | null}
 */
export function recolorNeutralInk(pixels, target) {
    let transparent = 0
    for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] <= 8) transparent++
    }
    if (!pixels.length || transparent < pixels.length / 4 * 0.005) return null
    const output = new Uint8ClampedArray(pixels)
    for (let i = 0; i + 3 < pixels.length; i += 4) {
        if (!pixels[i + 3]) continue
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
        const chroma = Math.max(r, g, b) - Math.min(r, g, b)
        // Smooth transition avoids halos around colored lettering.
        const neutral = 1 - Math.min(1, Math.max(0, (chroma - 12) / 36))
        for (let channel = 0; channel < 3; channel++) {
            output[i + channel] = Math.round(pixels[i + channel] * (1 - neutral) + target * neutral)
        }
    }
    return output
}
