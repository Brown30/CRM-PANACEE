import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import {
  ArrowLeft, LogOut, Plus, CheckCircle2, Clock, AlertTriangle, Users, Gauge,
  CalendarClock, MessageCircleQuestion, ShieldCheck, ImageDown, ListTodo, CheckCheck
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDateFr } from '@/lib/finance';
import {
  computeProductivityScore, getProductivityTier, isTaskOverdue, TASK_STATUS_LABEL, relativeTimeFr
} from '@/lib/tasks';
import { downloadTaskReminderImage } from '@/lib/taskReminderImage';

const EMPTY_FORM = { title: '', description: '', assigned_to: '', due_date: '', due_time: '' };
// Not real people to assign work to — the institution's own placeholder
// account, and someone no longer on the team.
const HIDDEN_FROM_ASSIGNEE_LIST = ['panacée éducation', 'peterson'];

export default function TasksPage() {
  const navigate = useNavigate();
  const { api, user, logout, canManageTasks } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  // When approving, lets the manager correct the completion time instead of
  // trusting whatever the assignee self-reported.
  const [approving, setApproving] = useState(null);
  const [approvalTime, setApprovalTime] = useState('');
  // Finishing a task needs an intentional second tap, not a single slip —
  // this holds which task that confirmation dialog is currently open for.
  const [confirmingDone, setConfirmingDone] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tasks', canManageTasks ? {} : { params: { assigned_to: user.id } });
      setTasks(data.tasks || []);
    } catch (err) { toast.error(err.message || 'Erreur chargement des tâches'); }
    if (canManageTasks) {
      try {
        const { data } = await api.get('/users');
        setUsers((data.users || [])
          .filter(u => u.active !== false)
          .filter(u => !HIDDEN_FROM_ASSIGNEE_LIST.includes((u.name || '').trim().toLowerCase())));
      } catch (err) { toast.error(err.message || 'Erreur chargement des utilisateurs'); }
    }
    setLoading(false);
  }, [api, user, canManageTasks]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const myTasks = useMemo(
    () => tasks.filter(t => t.assigned_to === user.id).sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1),
    [tasks, user.id]
  );
  const myScore = useMemo(() => computeProductivityScore(myTasks), [myTasks]);
  const myTier = getProductivityTier(myScore);

  const pendingApproval = useMemo(
    () => tasks.filter(t => t.status === 'completed_pending_approval').sort((a, b) => new Date(a.self_completed_at) - new Date(b.self_completed_at)),
    [tasks]
  );

  const userName = (id) => users.find(u => u.id === id)?.name || (id === user.id ? user.name : 'N/A');

  const scoreByUser = useMemo(() => {
    if (!canManageTasks) return [];
    return users.map(u => {
      const uTasks = tasks.filter(t => t.assigned_to === u.id);
      return { id: u.id, name: u.name, score: computeProductivityScore(uTasks) };
    }).filter(r => r.score !== null).sort((a, b) => a.score - b.score);
  }, [users, tasks, canManageTasks]);

  const handleCreate = async () => {
    if (!form.title.trim() || !form.assigned_to) { toast.error('Tâche et responsable requis'); return; }
    setSaving(true);
    try {
      const assignee = users.find(u => u.id === form.assigned_to);
      await api.post('/tasks', {
        title: form.title.trim(),
        description: form.description.trim() || null,
        assigned_to: form.assigned_to,
        assigned_to_name: assignee?.name || null,
        created_by: user.id,
        created_by_name: user.name,
        due_date: form.due_date || null,
        due_time: form.due_date ? (form.due_time || null) : null,
      });
      toast.success('Tâche créée');
      setShowCreate(false);
      setForm(EMPTY_FORM);
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur création'); }
    setSaving(false);
  };

  const handleConfirmDone = async () => {
    const task = confirmingDone;
    setConfirmingDone(null);
    try {
      await api.put(`/tasks/${task.id}`, { status: 'completed_pending_approval', self_completed_at: new Date().toISOString() });
      toast.success('Marquée comme terminée, en attente de validation');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const openApproval = (task) => {
    setApproving(task);
    const d = task.self_completed_at ? new Date(task.self_completed_at) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    setApprovalTime(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  };

  const handleApprove = async () => {
    try {
      await api.put(`/tasks/${approving.id}`, {
        status: 'approved',
        approved_completed_at: new Date(approvalTime).toISOString(),
        approved_by: user.id,
        approved_by_name: user.name,
        approved_at: new Date().toISOString(),
      });
      toast.success('Tâche approuvée');
      setApproving(null);
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const handleReject = async (task) => {
    try {
      await api.put(`/tasks/${task.id}`, { status: 'pending', self_completed_at: null });
      toast.success("Renvoyée — pas encore vraiment terminée");
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  // Shared card renderer — used for "my" pending tasks, "my" finished tasks,
  // and (for managers) the team-wide pending list, with small per-context
  // tweaks (whose name to show, whether the "Terminé" and "image" buttons
  // make sense here).
  const renderTaskCard = (t, { showAssignee = false, showDoneButton = false, showImageButton = false } = {}) => {
    const overdue = isTaskOverdue(t);
    const waitingApproval = t.status === 'completed_pending_approval';
    const done = t.status === 'approved';
    return (
      <div
        key={t.id}
        className={`rounded-2xl p-4 shadow-sm border transition-all ${
          done ? 'bg-emerald-50/60 border-emerald-100' : overdue ? 'bg-red-50 border-red-200' : waitingApproval ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200/60'
        }`}
        data-testid={`task-row-${t.id}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className={`font-semibold ${done ? 'text-emerald-800' : 'text-slate-800'}`} style={{ fontFamily: "'Outfit', sans-serif" }}>{t.title}</p>
              {done && <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />}
            </div>
            {showAssignee && <p className="text-xs text-indigo-600 font-medium mt-0.5">{t.assigned_to_name || userName(t.assigned_to)}</p>}
            {t.description ? (
              <p className="text-sm text-slate-500 mt-1">{t.description}</p>
            ) : !done ? (
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1 italic">
                <MessageCircleQuestion className="w-3 h-3" /> Pas de description — contactez le responsable en cas de doute
              </p>
            ) : null}
            {t.due_date && (
              <p className={`text-xs mt-2 flex items-center gap-1 font-medium ${overdue ? 'text-red-600' : 'text-slate-500'}`}>
                {overdue ? <AlertTriangle className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
                Échéance : {formatDateFr(t.due_date)}{t.due_time && ` à ${t.due_time}`}
              </p>
            )}
            <div className="flex items-center gap-2 mt-2 text-xs text-slate-400 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-slate-100">{TASK_STATUS_LABEL[t.status]}</span>
              <span>Ajoutée {relativeTimeFr(t.created_at)}{t.created_by_name ? ` par ${t.created_by_name}` : ''}</span>
              {done && t.approved_completed_at && <span>· Terminée {relativeTimeFr(t.approved_completed_at)}</span>}
            </div>
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            {showDoneButton && t.status === 'pending' && (
              <Button size="sm" className="h-9 text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={() => setConfirmingDone(t)} data-testid={`mark-done-btn-${t.id}`}>
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Terminé
              </Button>
            )}
            {showImageButton && (
              <Button size="sm" variant="outline" className="h-9 text-xs rounded-xl" onClick={() => downloadTaskReminderImage(t)} data-testid={`task-image-btn-${t.id}`}>
                <ImageDown className="w-3.5 h-3.5 mr-1" /> Image
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-8 h-8 border-3 border-indigo-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  // Separate, clearly-labeled places for pending vs. finished — a task
  // approved (or rejected) moves itself out of "En attente" automatically,
  // nothing to reconcile by hand.
  const myPending = myTasks.filter(t => t.status === 'pending' || t.status === 'completed_pending_approval');
  const myDone = myTasks.filter(t => t.status === 'approved');
  const myRejected = myTasks.filter(t => t.status === 'rejected');

  // Everyone else's still-open work, for the coordinator/admins to nudge —
  // the ones already awaiting approval are handled in that section above.
  const teamPending = canManageTasks
    ? tasks.filter(t => t.status === 'pending' && t.assigned_to !== user.id)
    : [];

  return (
    <div className="min-h-screen bg-slate-50" data-testid="tasks-page">
      <header className="sticky top-0 z-30 bg-gradient-to-r from-indigo-600 to-violet-600 shadow-sm">
        <div className="max-w-2xl mx-auto px-4 md:px-6 py-4 flex items-center justify-between">
          <button onClick={() => navigate('/choose-module')} className="flex items-center gap-1 text-sm text-indigo-100 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" /> Modules
          </button>
          <h1 className="font-bold text-white flex items-center gap-1.5 text-base" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <Gauge className="w-4 h-4" /> Productivité
          </h1>
          <Button variant="ghost" size="icon" onClick={() => { logout(); navigate('/login'); }} className="text-indigo-100 hover:text-white hover:bg-white/10 h-9 w-9">
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </header>

      <div className="max-w-2xl mx-auto p-4 md:p-6 space-y-5">
        {/* Nota de produtividade — c'est le vrai but du module, les tâches ne
            sont que la source de données. */}
        <div className="relative overflow-hidden rounded-3xl shadow-lg p-6 text-white bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950" data-testid="my-productivity-score">
          <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-indigo-500/20 blur-2xl" />
          <p className="text-xs text-indigo-200 font-semibold uppercase tracking-widest flex items-center gap-1.5 relative">
            <Gauge className="w-3.5 h-3.5" /> Ma note de productivité
          </p>
          {myScore === null ? (
            <p className="text-sm text-slate-300 mt-3 relative">Pas encore assez de tâches pour calculer une note.</p>
          ) : (
            <div className="flex items-baseline gap-2 mt-2 relative">
              <p className="text-4xl font-bold" style={{ fontFamily: "'Outfit', sans-serif", color: myTier.color }}>
                {myScore}%
              </p>
              <span
                className="text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ backgroundColor: `${myTier.color}26`, color: myTier.color }}
              >
                {myTier.label}
              </span>
            </div>
          )}
        </div>

        {canManageTasks && (
          <Button onClick={() => setShowCreate(true)} className="w-full h-11 rounded-2xl flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-semibold shadow-md" data-testid="task-create-btn">
            <Plus className="w-4 h-4" /> Nouvelle tâche
          </Button>
        )}

        {canManageTasks && pendingApproval.length > 0 && (
          <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-4 space-y-2" data-testid="tasks-pending-approval">
            <h3 className="font-semibold text-amber-700 text-sm flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <Clock className="w-4 h-4" /> À approuver ({pendingApproval.length})
            </h3>
            {pendingApproval.map(t => (
              <div key={t.id} className="bg-amber-50 rounded-xl p-3 text-sm" data-testid={`approval-row-${t.id}`}>
                <p className="font-medium text-slate-800">{t.title}</p>
                <p className="text-xs text-slate-500">{userName(t.assigned_to)} · déclarée terminée {relativeTimeFr(t.self_completed_at)}</p>
                <div className="flex gap-2 mt-2">
                  <Button size="sm" className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => openApproval(t)} data-testid={`approve-btn-${t.id}`}>
                    Approuver
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleReject(t)} data-testid={`reject-btn-${t.id}`}>
                    Pas vraiment fait
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2.5" data-testid="my-tasks-pending">
          <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <ListTodo className="w-4 h-4 text-indigo-500" /> Mes tâches en attente
          </h3>
          {myPending.map(t => renderTaskCard(t, { showDoneButton: true }))}
          {myPending.length === 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
              <p className="text-sm text-slate-400">Aucune tâche en attente</p>
            </div>
          )}
        </div>

        {canManageTasks && teamPending.length > 0 && (
          <div className="space-y-2.5" data-testid="team-tasks-pending">
            <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <Users className="w-4 h-4 text-indigo-500" /> Tâches de l'équipe en attente
            </h3>
            {teamPending.map(t => renderTaskCard(t, { showAssignee: true, showImageButton: true }))}
          </div>
        )}

        {myDone.length > 0 && (
          <div className="space-y-2.5" data-testid="my-tasks-done">
            <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <CheckCheck className="w-4 h-4 text-emerald-500" /> Tâches terminées
            </h3>
            {myDone.map(t => renderTaskCard(t))}
          </div>
        )}

        {myRejected.length > 0 && (
          <div className="space-y-2.5" data-testid="my-tasks-rejected">
            <h3 className="font-semibold text-slate-400 text-sm px-1">Tâches annulées</h3>
            {myRejected.map(t => renderTaskCard(t))}
          </div>
        )}

        {canManageTasks && scoreByUser.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4 space-y-1.5" data-testid="tasks-score-overview">
            <h3 className="font-semibold text-slate-800 text-sm flex items-center gap-1.5 mb-1" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <Users className="w-4 h-4" /> Notes de l'équipe
            </h3>
            {scoreByUser.map(r => {
              const tier = getProductivityTier(r.score);
              return (
                <div key={r.id} className="flex items-center justify-between text-xs px-2 py-1.5 rounded-lg" style={{ background: tier.key === 'pessima' ? '#FEF2F2' : 'transparent' }}>
                  <span className="text-slate-700">{r.name}</span>
                  <span className="flex items-center gap-2">
                    {tier.key === 'pessima' && <AlertTriangle className="w-3.5 h-3.5 text-red-500" />}
                    <span className="font-semibold" style={{ color: tier.color }}>{r.score}% · {tier.label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Nouvelle tâche */}
      <Dialog open={showCreate} onOpenChange={(open) => { if (!open) { setShowCreate(false); setForm(EMPTY_FORM); } }}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Nouvelle tâche</DialogTitle>
            <DialogDescription>Elle apparaîtra directement chez le responsable choisi</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold text-slate-500">Tâche</Label>
              <Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input-field mt-1" placeholder="Ex: Préparer la liste des participants" />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Description (optionnel)</Label>
              <Textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input-field mt-1" rows={2} />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Responsable</Label>
              <Select value={form.assigned_to} onValueChange={v => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger className="input-field mt-1"><SelectValue placeholder="Choisir une personne" /></SelectTrigger>
                <SelectContent>
                  {users.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <Label className="text-xs font-semibold text-slate-500">Échéance (optionnel)</Label>
                <Input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="input-field mt-1" />
              </div>
              <div className="flex-1">
                <Label className="text-xs font-semibold text-slate-500">Heure limite</Label>
                <Input type="time" value={form.due_time} onChange={e => setForm({ ...form, due_time: e.target.value })} className="input-field mt-1" disabled={!form.due_date} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving} className="btn-primary w-full" data-testid="task-create-submit">
              {saving ? 'Création...' : 'Créer la tâche'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation avant de marquer terminé — volontaire, pas accidentel */}
      <Dialog open={!!confirmingDone} onOpenChange={(open) => !open && setConfirmingDone(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="w-11 h-11 rounded-full bg-emerald-50 flex items-center justify-center mb-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
            </div>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Confirmer la fin de la tâche ?</DialogTitle>
            <DialogDescription>"{confirmingDone?.title}" sera marquée terminée et envoyée pour validation.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setConfirmingDone(null)}>Annuler</Button>
            <Button className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={handleConfirmDone} data-testid="confirm-done-btn">
              Oui, c'est terminé
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approbation avec correction d'heure */}
      <Dialog open={!!approving} onOpenChange={(open) => !open && setApproving(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Approuver "{approving?.title}"</DialogTitle>
            <DialogDescription>Corrigez l'heure si la personne ne l'a réellement terminée que plus tard</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500">Heure réelle de fin</Label>
            <Input type="datetime-local" value={approvalTime} onChange={e => setApprovalTime(e.target.value)} className="input-field mt-1" />
          </div>
          <DialogFooter>
            <Button onClick={handleApprove} className="btn-primary w-full" data-testid="approve-confirm-btn">Confirmer l'approbation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
