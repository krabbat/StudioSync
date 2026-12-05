import type { ReactNode } from 'react'

/** Uses the existing template utilities; opt-in preserves other callers' markup. */
export default function ReferenceFormGroup({enabled, children}: {enabled: boolean; children: ReactNode}) {
    return enabled
        ? <div className="rounded-design-control border border-border bg-muted p-6 space-y-4">{children}</div>
        : <>{children}</>
}
