// Match the sidebar's actual navigation hierarchy, including direct routes.
export function dashboardLocationKeys(pathname: string, student: boolean): [string, string?] {
    const path = pathname.replace(/\/+$/, '')
    const [, root, area, detail, action] = path.split('/')
    if (root !== 'dashboard' || !area) return ['Sidebar.dashboard']
    const sections: Record<string, string> = {
        'my-account': student ? 'Sidebar.studentProfile' : 'Sidebar.myAccount', family: 'FamilyAccess.family',
        overview: 'Sidebar.dashboard', studios: 'Sidebar.studio', students: 'Sidebar.students',
        goals: 'Sidebar.lessonBoard',
        'teaching-concept': 'Sidebar.lessonBoard',
        bands: 'Sidebar.bands', gigs: 'Sidebar.gigs', teachers: 'Sidebar.instructors',
        schedule: student ? 'Sidebar.studentCalendar' : 'Sidebar.schedule',
        lessons: student ? 'Sidebar.studentLessonOverview' : 'Sidebar.lessons',
        billing: student ? 'Sidebar.studentInvoices' : 'Sidebar.billing',
        resources: 'Sidebar.resources', messages: student ? 'Sidebar.studentMailClient' : 'Sidebar.messages',
        notifications: 'Sidebar.notifications', inventory: 'Sidebar.inventory',
        reports: 'Sidebar.reports', users: 'Sidebar.users', settings: 'Sidebar.settings',
        features: 'Sidebar.settings', 'studio-builder': 'Sidebar.studioBuilder',
        library: 'Sidebar.resources', projects: 'DashboardLocation.projects', kanban: 'DashboardLocation.kanban',
    }
    if (area === 'family' && detail) {
        const familySections: Record<string, string> = {
            board: 'Sidebar.lessonBoard', calendar: 'Sidebar.studentCalendar',
            lessons: 'Sidebar.studentLessonOverview', invoices: 'Sidebar.studentInvoices',
            materials: 'Sidebar.resources', mail: 'Sidebar.studentMailClient',
        }
        if (familySections[detail]) return [familySections[detail]]
    }
    const primary = sections[area] || 'DashboardLocation.workspace'
    if (area === 'students' && detail) return [primary, detail === 'add' ? 'DashboardLocation.addStudent' : action === 'edit' ? 'StudentProfile.updateProfile' : 'StudentProfile.profileAccess']
    if (area === 'bands' && detail) return [primary, 'DashboardLocation.bandProfile']
    if (area === 'resources' || area === 'library') return [primary, 'Resources.resourcesLibrary']
    if (area === 'features') return [primary, 'SettingsHub.sectionFeatures']
    if (area === 'settings') {
        const subsections: Record<string,string> = {
            features: 'SettingsHub.sectionFeatures',
            'gig-venues': 'SettingsHub.sectionGigVenues', general: 'SettingsHub.sectionAccount',
            'alumni-import': 'SettingsHub.sectionAlumniImport', 'media-storage': 'SettingsHub.sectionMediaStorage',
        }
        return [primary, detail ? subsections[detail] : undefined]
    }
    return [primary]
}
