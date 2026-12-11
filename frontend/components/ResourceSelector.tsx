'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { X, Search, FileText, Music, Video, Image, Link as LinkIcon, Package, CheckCircle2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useResources } from '@/hooks/useDashboardData'

interface ResourceSelectorProps {
  selectedIds: string[]
  onSelectionChange: (ids: string[]) => void
  isOpen: boolean
  onClose: () => void
}

const RESOURCE_TYPE_ICONS = {
  pdf: FileText,
  audio: Music,
  video: Video,
  image: Image,
  link: LinkIcon,
  physical: Package,
  other: FileText,
}

const RESOURCE_TYPE_COLORS = {
  pdf: 'text-error',
  audio: 'text-category-violet',
  video: 'text-information',
  image: 'text-success',
  link: 'text-information',
  physical: 'text-warning',
  other: 'text-secondary-foreground',
}

export default function ResourceSelector({ selectedIds, onSelectionChange, isOpen, onClose }: ResourceSelectorProps) {
  const tr = useTranslations('ResourceSelector')
  const { resources, loading } = useResources()
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState<string>('all')
  const [localSelectedIds, setLocalSelectedIds] = useState<string[]>(selectedIds)

  useEffect(() => {
    setLocalSelectedIds(selectedIds)
  }, [selectedIds, isOpen])

  const resourceTypeLabels: Record<string, string> = {
    pdf: tr('pdfs'), audio: tr('audio'), video: tr('video'),
    image: tr('images'), link: tr('links'), physical: tr('physicalItems'),
    other: tr('other')
  }
  const filteredResources = resources.filter((resource: any) => {
    const matchesSearch = resource.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         resource.description?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesType = filterType === 'all' || resource.resource_type === filterType
    return matchesSearch && matchesType
  })

  const toggleResource = (id: string) => {
    setLocalSelectedIds((prev: string[]) =>
      prev.includes(id) ? prev.filter((rid: string) => rid !== id) : [...prev, id]
    )
  }

  const handleConfirm = () => {
    onSelectionChange(localSelectedIds)
    onClose()
  }

  const handleCancel = () => {
    setLocalSelectedIds(selectedIds) // Reset to original
    onClose()
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleCancel()}>
      <DialogContent className="max-w-4xl max-h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader title={tr('selectResources')} />

        {/* Description */}
        <div className="px-6 -mt-2 mb-4">
          <p className="text-sm text-secondary-foreground">
            {tr('description')}
          </p>
        </div>

        {/* Search and Filter */}
        <div className="flex gap-3 mb-4">
          <div className="flex-1 relative">
            <Search className="z-10 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <ClearableSearchInput
              type="text"
              placeholder={tr('search')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-input rounded-design-control focus:ring-2 focus:ring-primary/20 focus:ring-inset focus:border-primary/30 outline-none"
             onClear={()=>setSearchQuery('')}/>
          </div>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-4 py-2 border border-input rounded-design-control focus:ring-2 focus:ring-primary/20 focus:ring-inset focus:border-primary/30 outline-none"
          >
            <option value="all">{tr('allTypes')}</option>
            <option value="pdf">{tr('pdfs')}</option>
            <option value="audio">{tr('audio')}</option>
            <option value="video">{tr('video')}</option>
            <option value="image">{tr('images')}</option>
            <option value="link">{tr('links')}</option>
            <option value="physical">{tr('physicalItems')}</option>
          </select>
        </div>

        {/* Selected Count */}
        <div className="mb-3 text-sm text-secondary-foreground">
          {tr('selectedCount', {count: localSelectedIds.length})}
        </div>

        {/* Resource List */}
        <div className="flex-1 overflow-y-auto border border-border rounded-design-control">
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="text-muted-foreground">{tr('loading')}</div>
            </div>
          ) : filteredResources.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
              <Package className="w-12 h-12 mb-2 opacity-50" />
              <p>{tr('noneFound')}</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filteredResources.map((resource: any) => {
                const Icon = RESOURCE_TYPE_ICONS[resource.resource_type as keyof typeof RESOURCE_TYPE_ICONS] || FileText
                const iconColor = RESOURCE_TYPE_COLORS[resource.resource_type as keyof typeof RESOURCE_TYPE_COLORS] || 'text-secondary-foreground'
                const isSelected = localSelectedIds.includes(resource.id)

                return (
                  <div
                    key={resource.id}
                    onClick={() => toggleResource(resource.id)}
                    className={`p-4 cursor-pointer transition-colors hover:bg-accent ${
                      isSelected ? 'bg-primary/5' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox */}
                      <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${
                        isSelected ? 'bg-primary border-primary' : 'border-input'
                      }`}>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-primary-foreground" />}
                      </div>

                      {/* Icon */}
                      <div className={`w-10 h-10 rounded-design-control bg-muted flex items-center justify-center flex-shrink-0 ${iconColor}`}>
                        <Icon className="w-5 h-5" />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <h4 className="font-semibold text-foreground truncate">{resource.title}</h4>
                        {resource.description && (
                          <p className="text-sm text-secondary-foreground line-clamp-2 mt-1">{resource.description}</p>
                        )}
                        <div className="flex items-center gap-2 mt-2">
                          <span className="text-xs px-2 py-1 bg-muted text-secondary-foreground rounded">
                            {resourceTypeLabels[resource.resource_type] || resource.resource_type.toUpperCase()}
                          </span>
                          {resource.category && (
                            <span className="text-xs text-muted-foreground">{resource.category}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            onClick={handleCancel}
            className="px-6 py-2 border border-input text-secondary-foreground rounded-design-control hover:bg-accent transition-colors"
          >
            {tr('cancel')}
          </Button>
          <Button
            onClick={handleConfirm}
            className="px-6 py-2 bg-primary text-primary-foreground rounded-design-control hover:bg-primary-hover transition-colors"
          >
            {tr('addSelected', {count: localSelectedIds.length})}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
