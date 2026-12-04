'use client'

import { useTranslations } from 'next-intl'
import { useState, useEffect } from 'react'
import { Plus, Filter, Calendar as CalendarIcon, User, X, Edit2, Trash2, Loader2, HardDrive } from 'lucide-react'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

interface Task {
    id: string
    title: string
    description: string
    priority: 'low' | 'medium' | 'high'
    dueDate?: string
    assignee?: string
}

interface Column {
    id: string
    title: string
    color: string
    tasks: Task[]
}

const mockColumns: Column[] = [
    {
        id: 'todo',
        title: 'To Do',
        color: 'bg-muted border-input',
        tasks: [
            {
                id: '1',
                title: 'Prepare Spring Recital Program',
                description: 'Select pieces and finalize schedule',
                priority: 'high',
                dueDate: 'March 1',
                assignee: 'John Smith'
            },
            {
                id: '2',
                title: 'Order New Music Books',
                description: 'Method books for new piano students',
                priority: 'medium',
                dueDate: 'Feb 15'
            }
        ]
    },
    {
        id: 'in-progress',
        title: 'In Progress',
        color: 'bg-information-soft border-information/30',
        tasks: [
            {
                id: '3',
                title: 'Student Progress Assessments',
                description: 'Q1 evaluations for all students',
                priority: 'high',
                assignee: 'Jane Doe'
            },
            {
                id: '4',
                title: 'Update Studio Website',
                description: 'Add new photos and testimonials',
                priority: 'low'
            }
        ]
    },
    {
        id: 'review',
        title: 'Review',
        color: 'bg-warning-soft border-warning/30',
        tasks: [
            {
                id: '5',
                title: 'New Curriculum Draft',
                description: 'Beginner guitar program outline',
                priority: 'medium',
                assignee: 'Bob Wilson'
            }
        ]
    },
    {
        id: 'done',
        title: 'Done',
        color: 'bg-success-soft border-success/30',
        tasks: [
            {
                id: '6',
                title: 'January Invoices',
                description: 'All invoices sent and processed',
                priority: 'high'
            },
            {
                id: '7',
                title: 'Studio Deep Clean',
                description: 'Monthly maintenance completed',
                priority: 'low'
            }
        ]
    }
]

const STORAGE_KEY = 'studiosync_kanban_v1'

export default function KanbanPage() {
  const t = useTranslations('Kanban')
    const [columns, setColumns] = useState<Column[]>(() => {
        if (typeof window === 'undefined') return mockColumns
        try {
            const saved = localStorage.getItem(STORAGE_KEY)
            if (saved) return JSON.parse(saved) as Column[]
        } catch {
            // ignore
        }
        return mockColumns
    })
    const [selectedTask, setSelectedTask] = useState<Task | null>(null)
    const [showAddModal, setShowAddModal] = useState(false)
    const [newTask, setNewTask] = useState({
        title: '',
        description: '',
        priority: 'medium',
        dueDate: '',
        assignee: ''
    })
    const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null)
    const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null)

    // Persist to localStorage whenever columns change
    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(columns))
        } catch {
            // storage quota exceeded or unavailable
        }
    }, [columns])

    const handleAddCard = (e: React.FormEvent) => {
        e.preventDefault()
        const newTaskObj: Task = {
            id: Math.random().toString(36).substr(2, 9),
            title: newTask.title,
            description: newTask.description,
            priority: newTask.priority as 'low' | 'medium' | 'high',
            dueDate: newTask.dueDate,
            assignee: newTask.assignee
        }

        setColumns(prev => prev.map(col =>
            col.id === 'todo' ? { ...col, tasks: [...col.tasks, newTaskObj] } : col
        ))

        setShowAddModal(false)
        setNewTask({ title: '', description: '', priority: 'medium', dueDate: '', assignee: '' })
    }

    const onDragStart = (e: React.DragEvent, taskId: string, sourceColId: string) => {
        e.dataTransfer.setData('taskId', taskId)
        e.dataTransfer.setData('sourceColId', sourceColId)
        setDraggedTaskId(taskId)
    }

    const onDragOver = (e: React.DragEvent, colId: string) => {
        e.preventDefault()
        setDragOverColumnId(colId)
    }

    const onDragLeave = () => {
        setDragOverColumnId(null)
    }

    const onDrop = (e: React.DragEvent, targetColId: string) => {
        e.preventDefault()
        const taskId = e.dataTransfer.getData('taskId')
        const sourceColId = e.dataTransfer.getData('sourceColId')

        setDragOverColumnId(null)
        setDraggedTaskId(null)

        if (sourceColId === targetColId) return

        const sourceCol = columns.find(c => c.id === sourceColId)
        const targetCol = columns.find(c => c.id === targetColId)
        const task = sourceCol?.tasks.find(t => t.id === taskId)

        if (sourceCol && targetCol && task) {
            setColumns(prev => prev.map(col => {
                if (col.id === sourceColId) {
                    return { ...col, tasks: col.tasks.filter(t => t.id !== taskId) }
                }
                if (col.id === targetColId) {
                    return { ...col, tasks: [...col.tasks, task] }
                }
                return col
            }))
        }
    }

    const getPriorityColor = (priority: string) => {
        switch (priority) {
            case 'high': return 'border-l-4 border-error bg-error-soft/50'
            case 'medium': return 'border-l-4 border-warning bg-warning-soft/50'
            case 'low': return 'border-l-4 border-success bg-success-soft/50'
            default: return 'border-l-4 border-border'
        }
    }

    const getPriorityBadge = (priority: string) => {
        const styles = {
            high: 'bg-error-soft text-error border-error/30',
            medium: 'bg-warning-soft text-warning border-warning/30',
            low: 'bg-success-soft text-success border-success/30',
        }

        return (
            <span className={`px-2 py-0.5 rounded text-xs font-medium border ${styles[priority as keyof typeof styles]}`}>
                {priority.toUpperCase()}
            </span>
        )
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="workspace-title">{t('projectBoard')}</h1>
                    <p className="text-sm text-muted-foreground font-medium mt-1 uppercase tracking-wider">{t('manageStudioProjectsAndTasks')}</p>
                </div>
                <div className="flex space-x-3">
                    <Button
                        variant="outline"
                        className="gap-2"
                    >
                        <Filter className="w-4 h-4" />
                        {t('filter')}
                    </Button>
                    <Button
                        onClick={() => setShowAddModal(true)}
                        className="gap-2"
                    >
                        <Plus className="w-4 h-4" />
                        {t('addTask')}
                    </Button>
                </div>
            </div>

            {/* Kanban Board */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {columns.map((column) => (
                    <div
                        key={column.id}
                        className="flex flex-col h-full min-h-[500px]"
                        onDragOver={(e) => onDragOver(e, column.id)}
                        onDragLeave={onDragLeave}
                        onDrop={(e) => onDrop(e, column.id)}
                    >
                        {/* Column Header */}
                        <div className={`p-4 rounded-t-2xl border-2 border-b-0 ${column.color} ${dragOverColumnId === column.id ? 'bg-muted' : ''}`}>
                            <div className="flex items-center justify-between">
                                <h3 className="font-bold text-foreground uppercase tracking-widest text-xs">{column.title}</h3>
                                <span className="bg-card px-2 py-0.5 rounded-full text-design-10 font-black shadow-design">
                                    {column.tasks.length}
                                </span>
                            </div>
                        </div>

                        {/* Task Cards */}
                        <div className={`flex-1 p-3 border-2 ${column.color} rounded-b-2xl space-y-3 transition-colors ${dragOverColumnId === column.id ? 'bg-muted' : ''}`}>
                            {column.tasks.map((task) => (
                                <div
                                    key={task.id}
                                    draggable
                                    onDragStart={(e) => onDragStart(e, task.id, column.id)}
                                    onClick={() => setSelectedTask(task)}
                                    className={`bg-card p-4 rounded-design-control shadow-design hover:shadow-design transition-all cursor-grab active:cursor-grabbing hover:scale-[1.02] ${getPriorityColor(task.priority)} ${draggedTaskId === task.id ? 'opacity-50' : ''}`}
                                >
                                    {/* Task Header */}
                                    <div className="flex items-start justify-between mb-2 gap-2">
                                        <h4 className="font-bold text-xs text-foreground flex-1 leading-tight">
                                            {task.title}
                                        </h4>
                                        {getPriorityBadge(task.priority)}
                                    </div>

                                    {/* Task Description */}
                                    <p className="text-design-10 text-muted-foreground mb-3 font-medium line-clamp-2">
                                        {task.description}
                                    </p>

                                    {/* Task Meta */}
                                    <div className="flex items-center justify-between text-design-10 text-muted-foreground font-bold uppercase tracking-tighter">
                                        {task.dueDate && (
                                            <div className="flex items-center gap-1">
                                                <CalendarIcon className="w-3 h-3" />
                                                <span>{task.dueDate}</span>
                                            </div>
                                        )}
                                        {task.assignee && (
                                            <div className="flex items-center gap-1.5 ml-auto">
                                                <span className="truncate max-w-[60px]">{task.assignee}</span>
                                                <div className="w-5 h-5 bg-accent rounded-full flex items-center justify-center text-accent-foreground text-design-8 font-black border border-ring">
                                                    {task.assignee.split(' ').map(n => n[0]).join('')}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}

                            {/* Add Card Button */}
                            <button
                                onClick={() => setShowAddModal(true)}
                                className="w-full p-4 border-2 border-dashed border-input rounded-design-control text-muted-foreground hover:border-ring hover:text-primary-text hover:bg-accent transition-all text-design-10 font-black uppercase tracking-widest active:scale-95"
                            >
                                {t('addCard')}
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            {/* Task Detail Modal */}
            <Dialog
                open={!!selectedTask}
                onOpenChange={(open) => !open && setSelectedTask(null)}
                size="md"
            >
                {selectedTask && (
                    <>
                        <DialogHeader title={selectedTask.title} />
                        <DialogContent>
                            <div className="space-y-6">
                                <div>
                                    <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-2">{t('description')}</label>
                                    <p className="text-sm text-secondary-foreground font-medium bg-muted p-4 rounded-design-control border border-border italic leading-relaxed">
                                        "{selectedTask.description}"
                                    </p>
                                </div>

                                <div className="grid grid-cols-3 gap-6">
                                    <div>
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-2">{t('priority')}</label>
                                        <div>{getPriorityBadge(selectedTask.priority)}</div>
                                    </div>

                                    {selectedTask.dueDate && (
                                        <div>
                                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-2">{t('dueDate')}</label>
                                            <p className="text-sm font-bold text-foreground flex items-center gap-2">
                                                <CalendarIcon className="w-4 h-4 text-primary-text" />
                                                {selectedTask.dueDate}
                                            </p>
                                        </div>
                                    )}

                                    {selectedTask.assignee && (
                                        <div>
                                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-2">{t('assignee')}</label>
                                            <p className="text-sm font-bold text-foreground flex items-center gap-2">
                                                <User className="w-4 h-4 text-primary-text" />
                                                {selectedTask.assignee}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </DialogContent>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setSelectedTask(null)} className="flex-1">
                                {t('close')}
                            </Button>
                            <Button className="flex-1 gap-2">
                                <Edit2 className="w-4 h-4" />
                                {t('editTask')}
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </Dialog>

            {/* Add Task Modal */}
            <Dialog
                open={showAddModal}
                onOpenChange={setShowAddModal}
                size="md"
            >
                <DialogHeader title={t('addNewTask')} />
                <DialogContent>
                    <form id="add-task-form" onSubmit={handleAddCard} className="space-y-4">
                        <div>
                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-1">{t('taskTitle')}</label>
                            <input
                                required
                                type="text"
                                value={newTask.title}
                                onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                placeholder={t('eGScheduleStudioCleaning')}
                            />
                        </div>
                        <div>
                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-1">{t('description')}</label>
                            <textarea
                                value={newTask.description}
                                onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-control font-bold text-secondary-foreground outline-none transition-all min-h-[100px] resize-none"
                                placeholder={t('detailedTaskDescription')}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-1">{t('priority')}</label>
                                <select
                                    value={newTask.priority}
                                    onChange={(e) => setNewTask({ ...newTask, priority: e.target.value as any })}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-control font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                >
                                    <option value="low">{t('low')}</option>
                                    <option value="medium">{t('medium')}</option>
                                    <option value="high">{t('high')}</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-1">{t('dueDate')}</label>
                                <input
                                    type="text"
                                    value={newTask.dueDate}
                                    onChange={(e) => setNewTask({ ...newTask, dueDate: e.target.value })}
                                    className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                    placeholder={t('eGMarch1')}
                                />
                            </div>
                        </div>
                        <div>
                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest block mb-1">{t('assignee')}</label>
                            <input
                                type="text"
                                value={newTask.assignee}
                                onChange={(e) => setNewTask({ ...newTask, assignee: e.target.value })}
                                className="w-full px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-control font-bold text-secondary-foreground outline-none transition-all"
                                placeholder={t('enterName')}
                            />
                        </div>
                    </form>
                </DialogContent>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setShowAddModal(false)} className="flex-1">
                        {t('cancel')}
                    </Button>
                    <Button type="submit" form="add-task-form" className="flex-[2] gap-2">
                        <Plus className="w-4 h-4" />
                        {t('createTask')}
                    </Button>
                </DialogFooter>
            </Dialog>
        </div>
    )
}
