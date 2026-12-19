// A task with no due_date never counts against the score — only tasks with a
// real deadline are judged "on time" or not.
function dueDatetime(task) {
  if (!task.due_date) return null;
  return new Date(`${task.due_date}T${task.due_time || '23:59:59'}`);
}

export function isTaskOverdue(task, now = new Date()) {
  if (task.status === 'approved' || task.status === 'rejected') return false;
  const due = dueDatetime(task);
  return !!due && now > due;
}

export function wasCompletedOnTime(task) {
  const due = dueDatetime(task);
  if (!due) return true;
  const completedAt = task.approved_completed_at || task.self_completed_at;
  if (!completedAt) return false;
  return new Date(completedAt) <= due;
}

// Percentage of resolved-or-overdue tasks (with a due date) completed on
// time, built from the person's accumulated task history — not reset
// per period. Still-open tasks not yet due don't count either way, there's
// nothing to judge yet. Returns null when there isn't enough data (lets the
// UI show "pas encore assez de données" instead of a misleading 0 or 100).
export function computeProductivityScore(tasks, now = new Date()) {
  const scored = (tasks || []).filter(t => t.due_date && (t.status === 'approved' || isTaskOverdue(t, now)));
  if (scored.length === 0) return null;
  const onTime = scored.filter(t => t.status === 'approved' && wasCompletedOnTime(t)).length;
  return Math.round((onTime / scored.length) * 100);
}

// Five levels from a 0-100 score. The thresholds are a first pass — easy to
// tune later without touching anything that calls this.
export const PRODUCTIVITY_TIERS = [
  { max: 29, key: 'pessima', label: 'Péssima', color: '#DC2626' },
  { max: 49, key: 'ruim', label: 'Ruim', color: '#EA580C' },
  { max: 69, key: 'mediana', label: 'Moyenne', color: '#D97706' },
  { max: 89, key: 'boa', label: 'Bonne', color: '#16A34A' },
  { max: 100, key: 'excelente', label: 'Excellente', color: '#059669' },
];

export function getProductivityTier(score) {
  if (score === null || score === undefined) return null;
  return PRODUCTIVITY_TIERS.find(t => score <= t.max) || PRODUCTIVITY_TIERS[PRODUCTIVITY_TIERS.length - 1];
}

export const TASK_STATUS_LABEL = {
  pending: 'À faire',
  completed_pending_approval: "En attente d'approbation",
  approved: 'Terminée',
  rejected: 'Rejetée',
};

// "il y a 3 heures" — shown both to whoever assigned the task (when they
// added it) and to the assignee (when they received it), from the same
// created_at.
export function relativeTimeFr(iso, now = new Date()) {
  if (!iso) return '';
  const diffMs = now.getTime() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} minute${min > 1 ? 's' : ''}`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} heure${h > 1 ? 's' : ''}`;
  const d = Math.floor(h / 24);
  if (d < 30) return `il y a ${d} jour${d > 1 ? 's' : ''}`;
  const mo = Math.floor(d / 30);
  return `il y a ${mo} mois`;
}

// Monday 00:00 to Sunday 23:59:59 containing `now`, shifted by `offsetWeeks`
// whole weeks (negative = earlier, positive = later) — lets the report and
// the task list both look at a week other than the current one.
export function getWeekRange(now = new Date(), offsetWeeks = 0) {
  const day = now.getDay();
  const diffToMonday = (day === 0 ? -6 : 1) - day;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(now.getDate() + diffToMonday + offsetWeeks * 7);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

// A lightweight weekly snapshot — not meant to replace the score, just to
// answer "how did this week go" in plain counts: scoped to whatever tasks
// were due this week, for whichever person(s) the caller already filtered
// `tasks` down to (one person, several, or the whole team).
export function computeWeeklyReport(tasks, now = new Date(), offsetWeeks = 0) {
  const { start, end } = getWeekRange(now, offsetWeeks);
  const inWeek = (tasks || []).filter(t => {
    if (!t.due_date) return false;
    const d = new Date(t.due_date);
    return d >= start && d <= end;
  });
  return {
    total: inWeek.length,
    completed: inWeek.filter(t => t.status === 'approved').length,
    completedLate: inWeek.filter(t => t.status === 'approved' && !wasCompletedOnTime(t)).length,
    pending: inWeek.filter(t => t.status === 'pending' || t.status === 'completed_pending_approval').length,
    overduePending: inWeek.filter(t => isTaskOverdue(t, now)).length,
  };
}
