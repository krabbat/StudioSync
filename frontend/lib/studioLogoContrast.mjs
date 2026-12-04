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
 * @returns {'normal' | 'inverted'}
 */
export function chooseLogoVariant(pixels, shade = 0.3) {
    if (pixels.length < 4) return 'inverted'
    const darkInk = linear(53)
    const lightInk = linear(185)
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
