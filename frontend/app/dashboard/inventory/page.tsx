'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { useTranslations } from 'next-intl'
import { useStudioFormatting } from '@/lib/useStudioFormatting'
import { useState } from 'react'
import {
    Plus, Search, Package, Music, BookOpen, Headphones,
    Edit, X, MapPin, ChevronLeft, ChevronRight, Filter,
    Loader2
} from 'lucide-react'
import { AnimatePresence } from 'framer-motion'
import { toast } from 'react-hot-toast'
import { useInventoryItems } from '@/hooks/useDashboardData'
import api from '@/services/api'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

interface InventoryItem {
    id: string
    name: string
    category: 'instrument' | 'equipment' | 'sheet-music' | 'accessories' | 'other'
    quantity: number
    available_quantity?: number
    condition: 'excellent' | 'good' | 'fair' | 'needs-repair'
    location: string
    value: number | string
    notes: string
    last_maintenance?: string
}

export default function InventoryPage() {
  const t = useTranslations('Inventory')
  const { money, currency } = useStudioFormatting()
    const { items, loading, refresh } = useInventoryItems()
    const [searchQuery, setSearchQuery] = useState('')
    const [filterCategory, setFilterCategory] = useState<string>('all')
    const [currentPage, setCurrentPage] = useState(1)
    const [showAddModal, setShowAddModal] = useState(false)
    const [editingItem, setEditingItem] = useState<InventoryItem | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const itemsPerPage = 10

    const categories = [
        { value: 'all', label: t('filterAll'), icon: Package },
        { value: 'instrument', label: t('filterInstruments'), icon: Music },
        { value: 'equipment', label: t('filterEquipment'), icon: Headphones },
        { value: 'sheet-music', label: t('filterSheetMusic'), icon: BookOpen },
    ]

    const filteredItems = items.filter(item => {
        const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            item.location.toLowerCase().includes(searchQuery.toLowerCase())
        const matchesCategory = filterCategory === 'all' || item.category === filterCategory
        return matchesSearch && matchesCategory
    })

    const totalPages = Math.ceil(filteredItems.length / itemsPerPage)
    const startIndex = (currentPage - 1) * itemsPerPage
    const currentItems = filteredItems.slice(startIndex, startIndex + itemsPerPage)

    const totalValue = items.reduce((acc, i) => acc + Number(i.value), 0)
    const lowStock = items.filter(i => (i.available_quantity || i.quantity) <= 2).length
    const needsRepair = items.filter(i => i.condition === 'needs-repair').length

    const ConditionBadge = ({ condition }: { condition: string }) => {
        const styles = {
            excellent: 'bg-success-soft text-success border-success/30',
            good: 'bg-information-soft text-information border-information/30',
            fair: 'bg-warning-soft text-warning border-warning/30',
            'needs-repair': 'bg-error-soft text-error border-error/30',
        }
        const style = styles[condition as keyof typeof styles] || styles.good
        const label = condition === 'needs-repair' ? t('needsRepair') : condition === 'excellent' ? t('conditionExcellent') : condition === 'fair' ? t('conditionFair') : t('conditionGood')

        return (
            <span className={`px-2 py-1 rounded-design-control text-xs font-bold border ${style}`}>
                {label}
            </span>
        )
    }

    const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setSubmitting(true)
        const formData = new FormData(e.currentTarget)
        const data = {
            name: formData.get('name'),
            category: formData.get('category'),
            quantity: Number(formData.get('quantity')),
            value: Number(formData.get('value')),
            condition: formData.get('condition'),
            location: formData.get('location'),
            notes: formData.get('notes'),
        }

        try {
            if (editingItem) {
                await api.patch(`/inventory/items/${editingItem.id}/`, data)
                toast.success(t('msgItemUpdated'))
            } else {
                await api.post('/inventory/items/', data)
                toast.success(t('msgItemAdded'))
            }
            setShowAddModal(false)
            setEditingItem(null)
            refresh()
        } catch (error) {
            console.error(error)
            toast.error(t('msgFailedToSaveItem'))
        } finally {
            setSubmitting(false)
        }
    }

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-20">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin mb-4" />
                <p className="text-muted-foreground font-bold tracking-wider uppercase text-xs">{t('synchronizingInventory')}</p>
            </div>
        )
    }

    return (
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 pb-12 space-y-4 sm:space-y-6 overflow-x-hidden">

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2">
                <div>
                    <h1 className="workspace-title">{t('inventory')}</h1>
                    <p className="text-design-10 sm:text-xs md:text-sm text-muted-foreground mt-0.5 font-medium uppercase tracking-wide">{t('manageYourStudioEquipment')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        onClick={() => {
                            setEditingItem(null)
                            setShowAddModal(true)
                        }}
                        className="w-full sm:w-auto px-4 py-2 bg-primary text-primary-foreground rounded-design-control hover:bg-primary-hover transition-all shadow-design text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 active:scale-95"
                    >
                        <Plus className="w-4 h-4" />
                        <span>{t('addItem')}</span>
                    </button>
                </div>
            </div>

            {/* Stats Cards - Responsive Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="bg-card p-2 sm:p-3 md:p-4 rounded-design-control sm:rounded-design-control border border-border shadow-design flex flex-col justify-between">
                    <div className="text-design-8 sm:text-design-9 font-black text-muted-foreground uppercase tracking-wide mb-0.5 sm:mb-1">{t('items')}</div>
                    <div className="text-lg sm:text-xl md:text-2xl font-black text-foreground">{items.length}</div>
                </div>

                <div className="bg-card p-2 sm:p-3 md:p-4 rounded-design-control sm:rounded-design-control border border-border shadow-design flex flex-col justify-between">
                    <div className="text-design-8 sm:text-design-9 font-black text-muted-foreground uppercase tracking-wide mb-0.5 sm:mb-1">{t('value', {currency})}</div>
                    <div className="text-lg sm:text-xl md:text-2xl font-black text-foreground">{money(totalValue)}</div>
                </div>

                <div className="bg-card p-2 sm:p-3 md:p-4 rounded-design-control sm:rounded-design-control border border-border shadow-design flex flex-col justify-between">
                    <div className="text-design-8 sm:text-design-9 font-black text-muted-foreground uppercase tracking-wide mb-0.5 sm:mb-1">{t('lowStock')}</div>
                    <div className="text-lg sm:text-xl md:text-2xl font-black text-warning">{lowStock}</div>
                </div>

                <div className="bg-card p-2 sm:p-3 md:p-4 rounded-design-control sm:rounded-design-control border border-border shadow-design flex flex-col justify-between">
                    <div className="text-design-8 sm:text-design-9 font-black text-muted-foreground uppercase tracking-wide mb-0.5 sm:mb-1">{t('repairs')}</div>
                    <div className="text-lg sm:text-xl md:text-2xl font-black text-error">{needsRepair}</div>
                </div>
            </div>

            {/* Filters & Controls Container */}
            <div className="bg-card p-2 sm:p-3 md:p-4 rounded-design-control sm:rounded-design-control border border-border shadow-design space-y-2 sm:space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">

                    {/* Category Filter Pills - Horizontal Scroll */}
                    <div className="w-full overflow-hidden">
                        <div className="flex p-1 bg-muted rounded-design-control border border-border overflow-x-auto w-full scrollbar-hide">
                            {categories.map(cat => {
                                const Icon = cat.icon
                                const isActive = filterCategory === cat.value
                                return (
                                    <button
                                        key={cat.value}
                                        onClick={() => setFilterCategory(cat.value)}
                                        className={`px-3 sm:px-4 py-2 rounded-design-control text-xs sm:text-sm font-bold transition-all whitespace-nowrap flex items-center gap-2 flex-shrink-0 ${isActive
                                            ? 'bg-card text-foreground shadow-design'
                                            : 'text-muted-foreground hover:text-secondary-foreground'
                                            }`}
                                    >
                                        <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-primary-text' : 'text-muted-foreground'}`} />
                                        {cat.label}
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    {/* Search Bar */}
                    <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
                        <div className="relative w-full sm:w-auto flex-1">
                            <Search className="z-10 pointer-events-none w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground" />
                            <ClearableSearchInput
                                type="text"
                                placeholder={t('search')}
                                className="w-full pl-10 pr-4 py-3 border border-border rounded-design-control text-sm focus:ring-2 focus:ring-ring outline-none font-medium transition-shadow shadow-design"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                             onClear={()=>setSearchQuery('')} wrapperClassName="sm:w-64"/>
                        </div>
                    </div>
                </div>
            </div>

            {/* Items List */}
            <div className="bg-card rounded-design-control border border-border overflow-hidden">
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full">
                        <thead className="bg-muted border-b border-border">
                            <tr>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('item')}</th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('category')}</th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('location')}</th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('condition')}</th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('qty')}</th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('value', {currency})}</th>
                                <th className="px-6 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {currentItems.length > 0 ? currentItems.map((item) => (
                                <tr key={item.id} className="hover:bg-accent transition-colors">
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 bg-warning-soft rounded-design-control flex items-center justify-center text-primary-text font-bold">
                                                {item.name[0]}
                                            </div>
                                            <div className="font-medium text-foreground">{item.name}</div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <span className="text-sm text-secondary-foreground capitalize">{item.category.replace('-', ' ')}</span>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <div className="flex items-center gap-1 text-sm text-secondary-foreground">
                                            <MapPin className="w-4 h-4" />
                                            {item.location}
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <ConditionBadge condition={item.condition} />
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-foreground">
                                        {item.quantity}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-foreground">
                                        {money(item.value)}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right">
                                        <button
                                            onClick={() => setEditingItem(item)}
                                            className="text-muted-foreground hover:text-primary-text transition-colors"
                                        >
                                            <Edit className="w-5 h-5" />
                                        </button>
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan={7} className="px-6 py-12 text-center">
                                        <div className="flex flex-col items-center gap-2">
                                            <Package className="w-12 h-12 text-muted-foreground" />
                                            <p className="text-muted-foreground font-medium">{t('noItemsFound')}</p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-border">
                    {currentItems.length > 0 ? currentItems.map((item) => (
                        <div key={item.id} className="p-4 space-y-3">
                            <div className="flex items-start justify-between">
                                <div className="flex items-center gap-3 flex-1">
                                    <div className="w-12 h-12 bg-warning-soft rounded-design-control flex items-center justify-center text-primary-text font-bold text-lg shrink-0">
                                        {item.name[0]}
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="font-semibold text-foreground truncate">{item.name}</h3>
                                        <p className="text-sm text-muted-foreground capitalize">{item.category.replace('-', ' ')}</p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setEditingItem(item)}
                                    className="text-muted-foreground hover:text-primary-text p-2 shrink-0"
                                >
                                    <Edit className="w-5 h-5" />
                                </button>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div>
                                    <p className="text-muted-foreground text-xs">{t('location')}</p>
                                    <p className="text-foreground font-medium flex items-center gap-1">
                                        <MapPin className="w-3 h-3" />
                                        {item.location}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">{t('quantity')}</p>
                                    <p className="text-foreground font-medium">{item.quantity}</p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">{t('value', {currency})}</p>
                                    <p className="text-foreground font-medium">{money(item.value)}</p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs mb-1">{t('condition')}</p>
                                    <ConditionBadge condition={item.condition} />
                                </div>
                            </div>
                        </div>
                    )) : (
                        <div className="p-12 text-center">
                            <Package className="w-12 h-12 text-muted-foreground mx-auto mb-2" />
                            <p className="text-muted-foreground font-medium">{t('noItemsFound')}</p>
                        </div>
                    )}
                </div>

                {/* Pagination */}
                <div className="p-4 sm:p-6 border-t border-border bg-muted/30 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="text-xs sm:text-sm text-secondary-foreground font-semibold text-center sm:text-left">
                        <span className="font-black text-foreground">{filteredItems.length > 0 ? startIndex + 1 : 0}</span> {t('to')} <span className="font-black text-foreground">{Math.min(startIndex + itemsPerPage, filteredItems.length)}</span> {t('of')} <span className="font-black text-foreground">{filteredItems.length}</span>
                    </div>
                    <div className="flex space-x-2">
                        <button
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="p-2 sm:p-2.5 border border-border rounded-design-control bg-card text-secondary-foreground hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-90 shadow-design"
                        >
                            <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                        <span className="px-3 sm:px-5 py-2 sm:py-2.5 bg-card border border-border rounded-design-control text-xs sm:text-sm font-black text-secondary-foreground shadow-design whitespace-nowrap">
                            {currentPage} / {totalPages || 1}
                        </span>
                        <button
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages || totalPages === 0}
                            className="p-2 sm:p-2.5 border border-border rounded-design-control bg-card text-secondary-foreground hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-90 shadow-design"
                        >
                            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Add/Edit Modal */}
            <Dialog
                open={showAddModal || !!editingItem}
                onOpenChange={(open) => {
                    if (!open) {
                        setShowAddModal(false)
                        setEditingItem(null)
                    }
                }}
                size="md"
            >
                <DialogHeader
                    title={editingItem ? 'Edit Item' : 'Add New Item'}
                />
                <DialogContent>
                    <form id="inventory-form" onSubmit={handleSave} className="space-y-4">
                        <div>
                            <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('itemName')}</label>
                            <input
                                name="name"
                                type="text"
                                required
                                defaultValue={editingItem?.name}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                placeholder={t('eGYamahaPiano')}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('category')}</label>
                                <select
                                    name="category"
                                    defaultValue={editingItem?.category || 'instrument'}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                >
                                    <option value="instrument">{t('instrument')}</option>
                                    <option value="equipment">{t('equipment')}</option>
                                    <option value="sheet-music">{t('sheetMusic')}</option>
                                    <option value="accessories">{t('accessories')}</option>
                                    <option value="other">{t('other')}</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('quantity')}</label>
                                <input
                                    name="quantity"
                                    type="number"
                                    required
                                    min="1"
                                    defaultValue={editingItem?.quantity || 1}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('value', {currency})}</label>
                                <input
                                    name="value"
                                    type="number"
                                    step="0.01"
                                    defaultValue={editingItem?.value}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('condition')}</label>
                                <select
                                    name="condition"
                                    defaultValue={editingItem?.condition || 'good'}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                >
                                    <option value="excellent">{t('excellent')}</option>
                                    <option value="good">{t('good')}</option>
                                    <option value="fair">{t('fair')}</option>
                                    <option value="needs-repair">{t('needsRepair')}</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('location')}</label>
                            <input
                                name="location"
                                type="text"
                                required
                                defaultValue={editingItem?.location}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                placeholder={t('roomOrShelfLocation')}
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-black text-muted-foreground uppercase tracking-widest mb-1">{t('notes')}</label>
                            <textarea
                                name="notes"
                                defaultValue={editingItem?.notes}
                                rows={3}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-ring rounded-design-control font-bold text-secondary-foreground outline-none transition-all resize-none"
                                placeholder={t('additionalNotes')}
                            />
                        </div>
                    </form>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            setShowAddModal(false)
                            setEditingItem(null)
                        }}
                        className="flex-1"
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        form="inventory-form"
                        disabled={submitting}
                        className="flex-[2] gap-2"
                    >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (editingItem ? 'Update' : 'Add') + ' Item'}
                    </Button>
                </DialogFooter>
            </Dialog>
        </div>
    )
}
