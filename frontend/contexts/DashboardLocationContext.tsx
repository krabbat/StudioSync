'use client'

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'

type Location = { path: string; label: string; owner: symbol }
type LocationContext = {
    location: Location | null
    setLocation: React.Dispatch<React.SetStateAction<Location | null>>
}
const Context = createContext<LocationContext | null>(null)

export function DashboardLocationProvider({ children }: { children: ReactNode }) {
    const [location, setLocation] = useState<Location | null>(null)
    return <Context.Provider value={{ location, setLocation }}>{children}</Context.Provider>
}

// Page-owned subsection; cleanup cannot erase a newer page's registration.
export function useDashboardSubsection(label: string) {
    const path = usePathname()
    const setLocation = useContext(Context)?.setLocation
    const owner = useRef(Symbol('dashboard-subsection'))
    useLayoutEffect(() => {
        if (!setLocation) return
        const token = owner.current
        setLocation(label ? { path, label, owner: token } : null)
        return () => setLocation(old => old?.owner === token ? null : old)
    }, [path, label, setLocation])
}

export function useCurrentDashboardSubsection() {
    const path = usePathname()
    const location = useContext(Context)?.location
    return location?.path === path ? location.label : ''
}
