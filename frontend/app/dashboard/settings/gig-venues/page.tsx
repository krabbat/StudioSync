'use client';

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, MapPin, Plus, Trash2, Users, X, Loader2, Check } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'react-hot-toast';

interface StudioUser {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    role: string;
}

interface Venue {
    id: string;
    name: string;
    address: string;
    notes: string;
    allowed_posters: string[];
    allowed_poster_names: string[];
    gigs_count: number;
}

const inp = 'w-full px-4 py-2.5 rounded-design-control border border-border bg-muted text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary focus:bg-card transition-all';
const lbl = 'block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5';

export default function GigVenuesPage() {
  const t = useTranslations('GigVenues')
    const [venues, setVenues] = useState<Venue[]>([]);
    const [users, setUsers] = useState<StudioUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);

    const [form, setForm] = useState({ name: '', address: '', notes: '', allowed_posters: [] as string[] });

    const load = useCallback(async () => {
        try {
            const [venuesRes, usersRes] = await Promise.all([
                api.get('/gigs/venues/'),
                api.get('/core/users/'),
            ]);
            setVenues(venuesRes.data.results ?? venuesRes.data ?? []);
            // Only show admins and teachers as potential authorized posters
            const all: StudioUser[] = usersRes.data.results ?? usersRes.data ?? [];
            setUsers(all.filter(u => u.role === 'admin' || u.role === 'teacher'));
        } catch {
            toast.error(t('msgFailedToLoadVenues'));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    function openCreate() {
        setEditingId(null);
        setForm({ name: '', address: '', notes: '', allowed_posters: [] });
        setShowForm(true);
    }

    function openEdit(v: Venue) {
        setEditingId(v.id);
        setForm({ name: v.name, address: v.address, notes: v.notes, allowed_posters: v.allowed_posters });
        setShowForm(true);
    }

    function togglePoster(userId: string) {
        setForm(f => ({
            ...f,
            allowed_posters: f.allowed_posters.includes(userId)
                ? f.allowed_posters.filter(id => id !== userId)
                : [...f.allowed_posters, userId],
        }));
    }

    async function save(e: React.FormEvent) {
        e.preventDefault();
        if (!form.name.trim()) { toast.error(t('msgVenueNameIsRequired')); return; }
        setSaving(true);
        try {
            if (editingId) {
                await api.patch(`/gigs/venues/${editingId}/`, form);
                toast.success(t('msgVenueUpdated'));
            } else {
                await api.post('/gigs/venues/', form);
                toast.success(t('msgVenueCreated'));
            }
            setShowForm(false);
            load();
        } catch (err: any) {
            toast.error(err.response?.data?.detail || err.response?.data?.name?.[0] || 'Failed to save venue');
        } finally {
            setSaving(false);
        }
    }

    async function deleteVenue(id: string) {
        if (!confirm(t('msgDeleteThisVenueExistingGigsWillNotBeAffected'))) return;
        setDeleting(id);
        try {
            await api.delete(`/gigs/venues/${id}/`);
            toast.success(t('msgVenueDeleted'));
            setVenues(v => v.filter(x => x.id !== id));
        } catch {
            toast.error(t('msgFailedToDeleteVenue'));
        } finally {
            setDeleting(null);
        }
    }

    return (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="pt-8 pb-6 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <Link href="/dashboard/settings" className="p-2 rounded-design-control hover:bg-accent text-muted-foreground hover:text-secondary-foreground transition-colors">
                        <ChevronLeft className="w-5 h-5" />
                    </Link>
                    <div>
                        <h1 className="workspace-title">{t('gigVenues')}</h1>
                        <p className="text-sm text-muted-foreground mt-0.5">{t('venuesYourStudioBooksGigsAtAndWhoSAllowedToPostForEach')}</p>
                    </div>
                </div>
                <button
                    onClick={openCreate}
                    className="flex items-center gap-2 px-4 py-2.5 bg-primary text-primary-foreground text-sm font-bold rounded-design-control hover:bg-primary/90 transition-colors shadow-design-raised shadow-primary/20"
                >
                    <Plus className="w-4 h-4" /> {t('addVenue')}
                </button>
            </div>

            {loading ? (
                <div className="flex justify-center py-20">
                    <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
                </div>
            ) : venues.length === 0 ? (
                <div className="bg-card rounded-design-group border border-border p-16 text-center shadow-design">
                    <MapPin className="w-10 h-10 text-muted-foreground mx-auto mb-4" />
                    <p className="font-bold text-secondary-foreground text-sm uppercase tracking-widest">{t('noVenuesYet')}</p>
                    <p className="text-xs text-muted-foreground mt-1 mb-6">{t('addTheVenuesYourStudioPerformsAtToStartPostingGigs')}</p>
                    <button onClick={openCreate} className="px-5 py-2.5 bg-primary text-primary-foreground text-sm font-bold rounded-design-control hover:bg-primary/90 transition-colors">
                        {t('addFirstVenue')}
                    </button>
                </div>
            ) : (
                <div className="space-y-3">
                    {venues.map(v => (
                        <div key={v.id} className="bg-card rounded-design-group border border-border shadow-design p-5 flex items-start gap-4 hover:shadow-design transition-shadow">
                            <div className="w-10 h-10 bg-primary/10 rounded-design-control flex items-center justify-center shrink-0">
                                <MapPin className="w-5 h-5 text-primary-text" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <button onClick={() => openEdit(v)} className="font-bold text-foreground text-sm hover:text-primary-text transition-colors text-left">
                                    {v.name}
                                </button>
                                {v.address && <p className="text-xs text-muted-foreground mt-0.5">{v.address}</p>}
                                <div className="flex items-center gap-3 mt-2 flex-wrap">
                                    {v.gigs_count > 0 && (
                                        <span className="text-design-10 font-black text-muted-foreground uppercase tracking-widest bg-muted px-2.5 py-1 rounded-full border border-border">
                                            {v.gigs_count} gig{v.gigs_count !== 1 ? 's' : ''}
                                        </span>
                                    )}
                                    {v.allowed_poster_names.length > 0 ? (
                                        <span className="flex items-center gap-1.5 text-design-10 font-bold text-primary-text uppercase tracking-widest">
                                            <Users className="w-3 h-3" />
                                            {v.allowed_poster_names.join(', ')}
                                        </span>
                                    ) : (
                                        <span className="text-design-10 font-bold text-muted-foreground uppercase tracking-widest">{t('adminOnly')}</span>
                                    )}
                                </div>
            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    onClick={() => openEdit(v)}
                                    className="px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-text hover:bg-primary/5 rounded-design-control transition-colors"
                                >
                                    {t('edit')}
                                </button>
                                <button
                                    onClick={() => deleteVenue(v.id)}
                                    disabled={deleting === v.id}
                                    className="p-1.5 text-muted-foreground hover:text-error hover:bg-error-soft rounded-design-control transition-colors disabled:opacity-40"
                                >
                                    {deleting === v.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Create / Edit drawer */}
            {showForm && (
                <>
                    <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" onClick={() => setShowForm(false)} />
                    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
                        <div className="bg-card w-full max-w-md rounded-t-3xl sm:rounded-design-panel shadow-design-raised animate-in slide-in-from-bottom sm:zoom-in-95 duration-300">
                            <div className="flex items-center justify-between px-6 py-5 border-b border-border">
                                <h2 className="text-base font-black text-foreground uppercase tracking-tight">
                                    {editingId ? 'Edit Venue' : 'New Venue'}
                                </h2>
                                <button onClick={() => setShowForm(false)} className="p-2 rounded-design-control hover:bg-accent text-muted-foreground transition-colors">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <form onSubmit={save} className="p-6 space-y-4">
                                <div>
                                    <label className={lbl}>{t('venueName')} <span className="text-error">*</span></label>
                                    <input
                                        type="text"
                                        value={form.name}
                                        onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                                        placeholder={t('eGTheVogue')}
                                        className={inp}
                                        required
                                        autoFocus
                                    />
                                </div>
                                <div>
                                    <label className={lbl}>{t('address')}</label>
                                    <input
                                        type="text"
                                        value={form.address}
                                        onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                                        placeholder={t('eG6259NCollegeAveIndianapolisIN')}
                                        className={inp}
                                    />
                                </div>
                                <div>
                                    <label className={lbl}>{t('notes')}</label>
                                    <textarea
                                        value={form.notes}
                                        onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                                        placeholder={t('loadInDetailsParkingContactInfo')}
                                        rows={2}
                                        className={`${inp} resize-none`}
                                    />
                                </div>

                                {users.length > 0 && (
                                    <div>
                                        <label className={lbl}>
                                            {t('authorizedToPostGigs')}
                                            <span className="ml-1 font-normal text-muted-foreground normal-case tracking-normal">(empty = admin only)</span>
                                        </label>
                                        <div className="space-y-1.5 mt-1">
                                            {users.map(u => {
                                                const selected = form.allowed_posters.includes(u.id);
                                                return (
                                                    <button
                                                        key={u.id}
                                                        type="button"
                                                        onClick={() => togglePoster(u.id)}
                                                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-design-control border text-left transition-all text-sm ${
                                                            selected
                                                                ? 'border-primary/30 bg-primary/5 text-primary-text'
                                                                : 'border-border bg-muted text-secondary-foreground hover:border-border'
                                                        }`}
                                                    >
                                                        <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-colors ${
                                                            selected ? 'border-primary bg-primary' : 'border-input bg-card'
                                                        }`}>
                                                            {selected && <Check className="w-3 h-3 text-white" />}
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <span className="font-semibold">{u.first_name} {u.last_name}</span>
                                                            <span className="text-xs text-muted-foreground ml-2">{u.email}</span>
                                                        </div>
                                                        <span className="text-design-10 font-black uppercase tracking-widest text-muted-foreground">{u.role}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="flex gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowForm(false)}
                                        className="flex-1 py-2.5 rounded-design-control text-sm font-semibold border border-border text-secondary-foreground hover:bg-accent transition-colors"
                                    >
                                        {t('cancel')}
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="flex-[2] py-2.5 rounded-design-control text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                                    >
                                        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                        {editingId ? 'Save Changes' : 'Create Venue'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
