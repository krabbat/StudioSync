// Repertoire-specific scale; the four-level exercise scale is unchanged.
export const securePlayColor='bg-[color-mix(in_srgb,hsl(var(--information)),hsl(var(--success)))]'
export const playRatingClasses=['','bg-error-soft text-error','bg-warning-soft text-warning','bg-information-soft text-information','bg-[color-mix(in_srgb,color-mix(in_srgb,hsl(var(--information)),hsl(var(--success)))_24%,hsl(var(--card)))] text-[color-mix(in_srgb,hsl(var(--information)),hsl(var(--success)))]','bg-success-soft text-success']
export const playRatingLabel=(rating:number)=>rating===5?'repReady':'r'+rating
