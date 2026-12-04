'use client'

import { useTranslations } from 'next-intl'
import {
    BarChart3, TrendingUp, Users, Download, Calendar, DollarSign,
    Loader2, FileText, Info, FileSpreadsheet, FileDown, Braces
} from 'lucide-react'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { useState } from 'react'
import * as ExcelJS from 'exceljs'

export default function ReportsPage() {
    const tr = useTranslations('Reports')
    const [downloading, setDownloading] = useState<string | null>(null)

    const reports = [
        {
            id: 'financial',
            title: tr('reportFinancialSummary'),
            description: tr('reportFinancialSummaryDescription'),
            icon: DollarSign,
            color: 'bg-success-soft',
            iconColor: 'text-success',
            borderColor: 'border-success/30',
            lastGenerated: 'Today, 9:00 AM'
        },
        {
            id: 'attendance',
            title: tr('reportAttendanceReport'),
            description: tr('reportAttendanceReportDescription'),
            icon: Calendar,
            color: 'bg-information-soft',
            iconColor: 'text-information',
            borderColor: 'border-information/30',
            lastGenerated: 'Yesterday'
        },
        {
            id: 'student-progress',
            title: tr('reportStudentProgress'),
            description: tr('reportStudentProgressDescription'),
            icon: TrendingUp,
            color: 'bg-category-violet-soft',
            iconColor: 'text-category-violet',
            borderColor: 'border-category-violet/30',
            lastGenerated: 'Last Week'
        },
        {
            id: 'students',
            title: tr('reportStudentDirectory'),
            description: tr('reportStudentDirectoryDescription'),
            icon: Users,
            color: 'bg-warning-soft',
            iconColor: 'text-warning',
            borderColor: 'border-warning/30',
            lastGenerated: 'Live Data'
        },
        {
            id: 'teachers',
            title: tr('reportInstructorDirectory'),
            description: tr('reportInstructorDirectoryDescription'),
            icon: Users,
            color: 'bg-category-pink-soft',
            iconColor: 'text-category-pink',
            borderColor: 'border-category-pink/30',
            lastGenerated: 'Live Data'
        },
        {
            id: 'users',
            title: tr('reportAllUsers'),
            description: tr('reportAllUsersDescription'),
            icon: Users,
            color: 'bg-category-cyan-soft',
            iconColor: 'text-category-cyan',
            borderColor: 'border-category-cyan/30',
            lastGenerated: 'Live Data'
        }
    ]

    const handleDownloadCSV = async (reportId: string) => {
        setDownloading(reportId)
        try {
            const response = await api.get(`/core/reports/export/?type=${reportId}`, {
                responseType: 'blob',
            })

            const url = window.URL.createObjectURL(new Blob([response.data]))
            const link = document.createElement('a')
            link.href = url
            link.setAttribute('download', `${reportId}_report.csv`)
            document.body.appendChild(link)
            link.click()
            link.parentNode?.removeChild(link)
            toast.success(tr('csvDownloaded'))
        } catch (error) {
            console.error('Download failed', error)
            toast.error(tr('downloadFailed'))
        } finally {
            setDownloading(null)
        }
    }

    const handleDownloadJSON = async (reportId: string) => {
        setDownloading(`${reportId}-json`)
        try {
            const response = await api.get(`/core/reports/export/?type=${reportId}&format=json`)
            const data = response.data
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
            const url = window.URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `${reportId}_report_${new Date().toISOString().split('T')[0]}.json`
            document.body.appendChild(link)
            link.click()
            link.parentNode?.removeChild(link)
            toast.success(tr('jsonDownloaded'))
        } catch (error) {
            console.error('JSON download failed', error)
            toast.error(tr('jsonDownloadFailed'))
        } finally {
            setDownloading(null)
        }
    }

    const handleDownloadExcel = async (reportId: string) => {
        setDownloading(`${reportId}-excel`)
        try {
            // Fetch the data from API
            const response = await api.get(`/core/reports/export/?type=${reportId}`)
            const data = response.data

            // Create a new workbook
            const workbook = new ExcelJS.Workbook()
            workbook.creator = 'StudioSync'
            workbook.created = new Date()

            const worksheet = workbook.addWorksheet(reportId.replace(/-/g, ' ').toUpperCase())

            // Configure based on report type
            if (reportId === 'students') {
                worksheet.columns = [
                    { header: 'Name', key: 'name', width: 25 },
                    { header: 'Email', key: 'email', width: 30 },
                    { header: 'Instrument', key: 'instrument', width: 18 },
                    { header: 'Status', key: 'status', width: 12 },
                    { header: 'Phone', key: 'phone', width: 18 },
                    { header: 'Enrollment Date', key: 'enrollment_date', width: 18 },
                ]
                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE67E22' } }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25
                if (Array.isArray(data)) {
                    data.forEach((item: any) => worksheet.addRow(item))
                }
            } else if (reportId === 'teachers') {
                worksheet.columns = [
                    { header: 'Name', key: 'name', width: 25 },
                    { header: 'Email', key: 'email', width: 30 },
                    { header: 'Specialties', key: 'specialties', width: 25 },
                    { header: 'Hourly Rate', key: 'hourly_rate', width: 14 },
                    { header: 'Status', key: 'status', width: 12 },
                ]
                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFAD1457' } }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25
                if (Array.isArray(data)) {
                    data.forEach((item: any) => worksheet.addRow(item))
                }
            } else if (reportId === 'users') {
                worksheet.columns = [
                    { header: 'Name', key: 'name', width: 25 },
                    { header: 'Email', key: 'email', width: 30 },
                    { header: 'Role', key: 'role', width: 15 },
                    { header: 'Date Joined', key: 'date_joined', width: 15 },
                    { header: 'Last Login', key: 'last_login', width: 15 },
                ]
                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00838F' } }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25
                if (Array.isArray(data)) {
                    data.forEach((item: any) => worksheet.addRow(item))
                }
            } else if (reportId === 'financial') {
                worksheet.columns = [
                    { header: 'Date', key: 'date', width: 15 },
                    { header: 'Description', key: 'description', width: 35 },
                    { header: 'Category', key: 'category', width: 20 },
                    { header: 'Amount', key: 'amount', width: 15 },
                    { header: 'Status', key: 'status', width: 12 }
                ]

                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FF27AE60' }
                }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25

                // Add financial data if available
                if (Array.isArray(data)) {
                    data.forEach((item: any) => {
                        worksheet.addRow(item)
                    })
                }
            } else if (reportId === 'attendance') {
                worksheet.columns = [
                    { header: 'Student', key: 'student', width: 25 },
                    { header: 'Total Lessons', key: 'total', width: 15 },
                    { header: 'Attended', key: 'attended', width: 15 },
                    { header: 'Cancelled', key: 'cancelled', width: 15 },
                    { header: 'Attendance %', key: 'percentage', width: 15 }
                ]

                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FF3498DB' }
                }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25

                if (Array.isArray(data)) {
                    data.forEach((item: any) => {
                        worksheet.addRow(item)
                    })
                }
            } else if (reportId === 'student-progress') {
                worksheet.columns = [
                    { header: 'Student', key: 'student', width: 25 },
                    { header: 'Goal', key: 'goal', width: 35 },
                    { header: 'Status', key: 'status', width: 15 },
                    { header: 'Progress', key: 'progress', width: 15 },
                    { header: 'Target Date', key: 'target_date', width: 15 }
                ]

                worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
                worksheet.getRow(1).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FF8E44AD' }
                }
                worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
                worksheet.getRow(1).height = 25

                if (Array.isArray(data)) {
                    data.forEach((item: any) => {
                        worksheet.addRow(item)
                    })
                }
            }

            // Add borders to all cells
            worksheet.eachRow((row, rowNumber) => {
                row.eachCell((cell) => {
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FFD3D3D3' } },
                        left: { style: 'thin', color: { argb: 'FFD3D3D3' } },
                        bottom: { style: 'thin', color: { argb: 'FFD3D3D3' } },
                        right: { style: 'thin', color: { argb: 'FFD3D3D3' } }
                    }
                })
            })

            // Generate Excel file
            const buffer = await workbook.xlsx.writeBuffer()
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
            const url = window.URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `${reportId}_report_${new Date().toISOString().split('T')[0]}.xlsx`
            document.body.appendChild(link)
            link.click()
            link.parentNode?.removeChild(link)

            toast.success(tr('excelDownloaded'))
        } catch (error) {
            console.error('Excel download failed', error)
            toast.error(tr('excelDownloadFailed'))
        } finally {
            setDownloading(null)
        }
    }

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="workspace-title">{tr('reportsAnalytics')}</h1>
                    <p className="text-sm text-secondary-foreground mt-1">{tr('exportBusinessInsightsAndPerformanceMetrics')}</p>
                </div>
                <div className="flex items-center gap-2 px-3 py-2 bg-information-soft border border-information/30 rounded-design-control">
                    <BarChart3 className="w-5 h-5 text-information" />
                    <span className="text-sm font-medium text-information">{tr('reportCount', { count: reports.length })}</span>
                </div>
            </div>

            {/* Reports Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {reports.map((report) => (
                    <div
                        key={report.id}
                        className="bg-card rounded-design-control border border-border p-4 sm:p-5 hover:shadow-design transition-shadow"
                    >
                        <div className="flex items-start gap-4">
                            {/* Icon */}
                            <div className={`w-12 h-12 ${report.color} rounded-design-control flex items-center justify-center border ${report.borderColor} shrink-0`}>
                                <report.icon className={`w-6 h-6 ${report.iconColor}`} />
                            </div>

                            {/* Content */}
                            <div className="flex-1 min-w-0">
                                <h3 className="font-semibold text-foreground mb-1">{report.title}</h3>
                                <p className="text-sm text-secondary-foreground mb-2">{report.description}</p>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <div className="w-1.5 h-1.5 bg-muted-foreground rounded-full"></div>
                                    <span>{report.lastGenerated}</span>
                                </div>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="mt-4 flex flex-wrap gap-2">
                            <button
                                onClick={() => handleDownloadCSV(report.id)}
                                disabled={downloading === report.id}
                                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-secondary-foreground bg-muted rounded-design-control hover:bg-accent disabled:opacity-50 transition-colors"
                            >
                                {downloading === report.id ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span className="hidden sm:inline">{tr('exporting')}</span>
                                    </>
                                ) : (
                                    <>
                                        <FileDown className="w-4 h-4" />
                                        <span>CSV</span>
                                    </>
                                )}
                            </button>

                            <button
                                onClick={() => handleDownloadExcel(report.id)}
                                disabled={downloading === `${report.id}-excel`}
                                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-primary-foreground bg-primary rounded-design-control hover:bg-primary-hover disabled:opacity-50 transition-colors"
                            >
                                {downloading === `${report.id}-excel` ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span className="hidden sm:inline">{tr('exporting')}</span>
                                    </>
                                ) : (
                                    <>
                                        <FileSpreadsheet className="w-4 h-4" />
                                        <span>Excel</span>
                                    </>
                                )}
                            </button>

                            <button
                                onClick={() => handleDownloadJSON(report.id)}
                                disabled={downloading === `${report.id}-json`}
                                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-primary-foreground bg-primary rounded-design-control hover:bg-primary-hover disabled:opacity-50 transition-colors"
                            >
                                {downloading === `${report.id}-json` ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span className="hidden sm:inline">{tr('exporting')}</span>
                                    </>
                                ) : (
                                    <>
                                        <Braces className="w-4 h-4" />
                                        <span>JSON</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            {/* Info Card */}
            <div className="bg-information-soft border border-information/30 rounded-design-control p-4 sm:p-5 flex items-start gap-4">
                <div className="w-10 h-10 bg-information-soft rounded-design-control flex items-center justify-center border border-information/30 shrink-0">
                    <Info className="w-5 h-5 text-information" />
                </div>
                <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-information mb-1">{tr('needCustomReports')}</h3>
                    <p className="text-sm text-information leading-relaxed">
                        {tr('weReBuildingMoreAdvancedAnalyticsContactSupportToRequestSpecificDataPointsO')}
                    </p>
                </div>
            </div>

            {/* Export Info */}
            <div className="bg-muted border border-border rounded-design-control p-4">
                <h4 className="text-sm font-semibold text-foreground mb-2">{tr('exportFormats')}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm text-secondary-foreground">
                    <div className="flex items-start gap-2">
                        <FileDown className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                        <div>
                            <strong className="text-foreground">CSV:</strong> {tr('simpleTextFormatCompatibleWithAllSpreadsheetApps')}
                        </div>
                    </div>
                    <div className="flex items-start gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-success mt-0.5 shrink-0" />
                        <div>
                            <strong className="text-foreground">Excel:</strong> {tr('richFormattingWithStyledHeadersAndBorders')}
                        </div>
                    </div>
                    <div className="flex items-start gap-2">
                        <Braces className="w-4 h-4 text-information mt-0.5 shrink-0" />
                        <div>
                            <strong className="text-foreground">JSON:</strong> {tr('structuredDataForDevelopersAndIntegrations')}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
