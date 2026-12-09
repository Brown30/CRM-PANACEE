import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, GraduationCap, Calendar, Phone, Check, X, Plus, ClipboardList, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, UserPlus, Search, AlertTriangle, AlertCircle, Download, Wallet, CheckCircle2, CircleDotDashed, CircleDashed } from 'lucide-react';
import { toast } from 'sonner';
import { formatDateFr, todayStr, formatAmount } from '@/lib/finance';
import { weekendDatesBetween, dayLabel } from '@/lib/pedagogie';
import { buildInscritosListPdf, buildInscritosListCsv, downloadCsvFile } from '@/lib/inscritosExport';
import { slugifyFileName } from '@/lib/certificate';

const PAYMENT_LABEL = { complete: 'Payé intégralement', partial: 'Payé partiellement', none: 'Rien payé' };
const PAYMENT_BADGE_CLASS = {
  complete: 'bg-emerald-100 text-emerald-700', partial: 'bg-amber-100 text-amber-700', none: 'bg-red-100 text-red-600'
};

// The 3 states a session's attendance can be in for one participant —
// "absent" is the default, matching how an unmarked lead already reads.
const STATUS_ORDER = ['absent', 'present', 'absent_motif'];
const STATUS_META = {
  present: { label: 'Présent', icon: Check, badgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  absent: { label: 'Absent', icon: X, badgeClass: 'bg-slate-100 text-slate-500 border-slate-200' },
  absent_motif: { label: 'Absent avec motif', icon: AlertCircle, badgeClass: 'bg-amber-100 text-amber-700 border-amber-200' },
};

export default function PresenceCourseDetailPage() {
  const { marathonId } = useParams();
  const navigate = useNavigate();
  const { api, isAdmin, canManagePresence } = useAuth();

  const [marathon, setMarathon] = useState(null);
  const [extraDates, setExtraDates] = useState([]);
  const [roster, setRoster] = useState([]);
  const [selectedDate, setSelectedDate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [rosterStatusFilter, setRosterStatusFilter] = useState('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportFormat, setExportFormat] = useState('pdf');
  const [openRowId, setOpenRowId] = useState(null);
  // The row currently prompting for a reason — "absent avec motif" needs one
  // typed in before it can save, unlike the other two options.
  const [reasonDialogRow, setReasonDialogRow] = useState(null);
  const [reasonDraft, setReasonDraft] = useState('');
  const [savingReason, setSavingReason] = useState(false);

  const [showAddDate, setShowAddDate] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const [showReport, setShowReport] = useState(false);
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [paidByLead, setPaidByLead] = useState({});
  const [expandedRiskId, setExpandedRiskId] = useState(null);

  const [showAddParticipant, setShowAddParticipant] = useState(false);
  const [inscritLeads, setInscritLeads] = useState([]);
  const [loadingInscrits, setLoadingInscrits] = useState(false);
  const [promotingId, setPromotingId] = useState(null);
  const [participantSearch, setParticipantSearch] = useState('');

  const datesScrollRef = useRef(null);
  const scrollDates = (direction) => {
    datesScrollRef.current?.scrollBy({ left: direction * 220, behavior: 'smooth' });
  };

  const fetchBase = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: mData }, { data: exData }] = await Promise.all([
        api.get(`/marathons/${marathonId}`),
        api.get('/pedagogie/extra-dates', { params: { marathon_id: marathonId } })
      ]);
      setMarathon(mData.marathon);
      setExtraDates(exData.dates || []);
    } catch { toast.error('Erreur chargement'); }
    setLoading(false);
  }, [api, marathonId]);

  useEffect(() => { fetchBase(); }, [fetchBase]);

  const filteredInscritLeads = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return inscritLeads;
    return inscritLeads.filter(l => l.full_name?.toLowerCase().includes(q) || l.phone?.includes(q));
  }, [inscritLeads, participantSearch]);

  // Same rule already used on the Paiements page: "complete" only means
  // anything once a participation fee is configured for the course.
  const getPaymentStatus = useCallback((row) => {
    if (row.participation_paid <= 0) return 'none';
    if (marathon?.participation_fee > 0 && row.participation_paid >= marathon.participation_fee) return 'complete';
    return 'partial';
  }, [marathon]);

  const filteredRoster = useMemo(
    () => roster
      .filter(r => rosterStatusFilter === 'all' || r.attendance_status === rosterStatusFilter)
      .filter(r => !isAdmin || paymentStatusFilter === 'all' || getPaymentStatus(r) === paymentStatusFilter),
    [roster, rosterStatusFilter, paymentStatusFilter, isAdmin, getPaymentStatus]
  );

  const paymentCounts = useMemo(() => roster.reduce((acc, r) => {
    acc[getPaymentStatus(r)]++;
    return acc;
  }, { complete: 0, partial: 0, none: 0 }), [roster, getPaymentStatus]);

  const sessions = useMemo(() => {
    if (!marathon) return [];
    const weekend = weekendDatesBetween(marathon.end_date, marathon.course_end_date).map(date => ({ date, type: 'weekend' }));
    const extra = extraDates.map(e => ({ date: e.date, type: 'extra', id: e.id, label: e.label }));
    const byDate = new Map();
    for (const s of [...weekend, ...extra]) byDate.set(s.date, s.type === 'extra' ? s : (byDate.get(s.date) || s));
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [marathon, extraDates]);

  // Default to the most recent class day that already happened, so opening the
  // page lands on "today's" or the last relevant session, not some future date.
  useEffect(() => {
    if (selectedDate || sessions.length === 0) return;
    const today = todayStr();
    const past = sessions.filter(s => s.date <= today);
    setSelectedDate(past.length > 0 ? past[past.length - 1].date : sessions[0].date);
  }, [sessions, selectedDate]);

  const loadRoster = useCallback(async () => {
    if (!selectedDate) { setRoster([]); return; }
    setRosterLoading(true);
    try {
      // Only Participants show up here — whether someone counts as a
      // participant at all is decided on the Leads page, not here.
      const { data } = await api.get('/attendance', { params: { marathon_id: marathonId, date: selectedDate, status: 'Participant' } });
      setRoster(data.roster || []);
    } catch { toast.error('Erreur chargement présence'); }
    setRosterLoading(false);
  }, [api, marathonId, selectedDate]);

  useEffect(() => { loadRoster(); }, [loadRoster]);

  // Anyone who can manage presence at all can change it any direction,
  // including correcting a mistaken "Présent" back to absent — admins and
  // the Directeur Pédagogique; everyone else with access to this page (e.g.
  // a plain pedagogia grant) can only view it.
  const canChangeStatus = () => canManagePresence;

  const handleSetStatus = async (row, newStatus, reasonText = '') => {
    if (!canChangeStatus(row, newStatus)) {
      toast.error('Seul un admin ou le Directeur Pédagogique peut modifier la présence');
      return;
    }
    const previousStatus = row.attendance_status;
    const previousReason = row.attendance_reason;
    setSavingId(row.lead_id);
    setRoster(prev => prev.map(r => r.lead_id === row.lead_id
      ? { ...r, attendance_status: newStatus, attendance_reason: newStatus === 'absent_motif' ? reasonText : '', present: newStatus === 'present' }
      : r
    ));
    try {
      await api.post('/attendance/mark', {
        marathon_id: marathonId, lead_id: row.lead_id, date: selectedDate,
        attendance_status: newStatus, reason: newStatus === 'absent_motif' ? reasonText : null,
        skip_status_update: true
      });
      await loadRoster();
    } catch (err) {
      toast.error(err.message || 'Erreur enregistrement');
      setRoster(prev => prev.map(r => r.lead_id === row.lead_id ? { ...r, attendance_status: previousStatus, attendance_reason: previousReason } : r));
    }
    setSavingId(null);
  };

  const handleStatusOptionClick = (row, newStatus) => {
    setOpenRowId(null);
    if (newStatus === 'absent_motif') {
      setReasonDialogRow(row);
      setReasonDraft(row.attendance_status === 'absent_motif' ? (row.attendance_reason || '') : '');
      return;
    }
    handleSetStatus(row, newStatus);
  };

  const handleConfirmReason = async () => {
    if (!reasonDraft.trim()) { toast.error('Motif requis'); return; }
    setSavingReason(true);
    await handleSetStatus(reasonDialogRow, 'absent_motif', reasonDraft.trim());
    setSavingReason(false);
    setReasonDialogRow(null);
  };

  const handleExportRoster = () => {
    const rows = filteredRoster.map(r => ({
      full_name: r.full_name,
      phone: r.phone,
      attendance_label: STATUS_META[r.attendance_status]?.label || r.attendance_status,
      payment_label: PAYMENT_LABEL[getPaymentStatus(r)]
    }));
    const columns = [
      { key: 'full_name', label: 'Nom complet', width: 180 },
      { key: 'phone', label: 'Téléphone', width: 120 },
      { key: 'attendance_label', label: 'Présence', width: 140 },
      { key: 'payment_label', label: 'Paiement', width: 140 },
    ];
    const filenameBase = `Presence_Paiement_${slugifyFileName(marathon.name)}_${selectedDate}`;
    if (exportFormat === 'csv') {
      downloadCsvFile(buildInscritosListCsv({ rows, columns }), `${filenameBase}.csv`);
    } else {
      const pdf = buildInscritosListPdf({
        title: 'Présence et paiement',
        subtitle: `${marathon.name} (${marathon.formation}) — ${formatDateFr(selectedDate)}`,
        rows, columns
      });
      pdf.save(`${filenameBase}.pdf`);
    }
    setShowExportDialog(false);
  };

  // Inscrit -> Participant is still a deliberate, explicit action (not an
  // automatic side effect of marking presence) — this just lets whoever
  // manages Présence do that promotion without leaving the page to find the
  // lead on the Leads list first.
  const openAddParticipant = async () => {
    setShowAddParticipant(true);
    setParticipantSearch('');
    setLoadingInscrits(true);
    try {
      const { data } = await api.get('/leads', { params: { marathon_id: marathonId, status: 'Inscrit' } });
      setInscritLeads(data.leads || []);
    } catch { toast.error('Erreur chargement'); }
    setLoadingInscrits(false);
  };

  const handlePromote = async (lead) => {
    setPromotingId(lead.id);
    try {
      await api.put(`/leads/${lead.id}`, { status: 'Participant' });
      toast.success(`${lead.full_name} ajouté comme participant`);
      setInscritLeads(prev => prev.filter(l => l.id !== lead.id));
      await loadRoster();
    } catch (err) { toast.error(err.message || 'Erreur'); }
    setPromotingId(null);
  };

  const handleAddDate = async (e) => {
    e.preventDefault();
    if (!newDate) { toast.error('Date requise'); return; }
    try {
      await api.post('/pedagogie/extra-dates', { marathon_id: marathonId, date: newDate, label: newLabel.trim() || null });
      toast.success('Date de cours ajoutée');
      setShowAddDate(false);
      setNewDate('');
      setNewLabel('');
      const { data } = await api.get('/pedagogie/extra-dates', { params: { marathon_id: marathonId } });
      setExtraDates(data.dates || []);
      setSelectedDate(newDate);
    } catch (err) {
      toast.error(err.message || 'Erreur');
    }
  };

  const handleDeleteDate = async (id) => {
    try {
      await api.delete(`/pedagogie/extra-dates/${id}`);
      toast.success('Date supprimée');
      const { data } = await api.get('/pedagogie/extra-dates', { params: { marathon_id: marathonId } });
      setExtraDates(data.dates || []);
      if (selectedDate && !sessions.some(s => s.date === selectedDate)) setSelectedDate(null);
    } catch { toast.error('Erreur suppression'); }
  };

  const toggleReport = async () => {
    if (showReport) { setShowReport(false); return; }
    setShowReport(true);
    if (report) return;
    setReportLoading(true);
    try {
      const { data } = await api.get('/pedagogie/attendance-report', { params: { marathon_id: marathonId } });
      setReport(data);
      // Only an admin can see what someone's already paid — fetched
      // alongside the report, not exposed to the Directeur Pédagogique or
      // anyone else who can merely view this page.
      if (isAdmin) {
        const { data: payData } = await api.get('/payments/summary', { params: { marathon_id: marathonId } });
        const map = {};
        for (const r of payData.rows || []) map[r.lead_id] = r.participation_paid;
        setPaidByLead(map);
      }
    } catch { toast.error('Erreur chargement rapport'); }
    setReportLoading(false);
  };

  const presentCount = roster.filter(r => r.present === true).length;

  if (loading) return (
    <div className="flex justify-center py-20">
      <div className="w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!marathon) return null;

  return (
    <div className="p-4 md:p-6 space-y-4" data-testid="presence-course-detail-page">
      <button onClick={() => navigate('/pedagogie/presence')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="w-4 h-4" /> Retour aux cours
      </button>

      <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-purple-100 flex items-center justify-center shrink-0">
            <GraduationCap className="w-6 h-6 text-purple-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900" style={{ fontFamily: "'Outfit', sans-serif" }}>{marathon.name}</h2>
            <p className="text-sm text-slate-500">{marathon.formation}</p>
          </div>
        </div>
        {marathon.end_date && marathon.course_end_date ? (
          <p className="flex items-center gap-1 text-xs text-slate-400 mt-3">
            <Calendar className="w-3.5 h-3.5" /> {formatDateFr(marathon.end_date)} - {formatDateFr(marathon.course_end_date)}
          </p>
        ) : (
          <p className="text-xs text-amber-600 mt-3">
            Définissez la date de fin des inscriptions et la date de fin du cours (page Marathons) pour générer les dates de cours automatiquement.
          </p>
        )}
      </div>

      {/* Attendance report — up top as a collapsible card, so it doesn't take
          scrolling past the whole roster to reach on a big class. */}
      <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm" data-testid="pedagogie-report-card">
        <button onClick={toggleReport} className="w-full flex items-center justify-between p-4" data-testid="pedagogie-toggle-report">
          <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <ClipboardList className="w-4 h-4 text-purple-500" />
            Rapport de présence
          </span>
          {showReport ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>

        {showReport && (
          <div className="px-4 pb-4">
            {reportLoading ? (
              <div className="flex justify-center py-10">
                <div className="w-6 h-6 border-3 border-purple-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : report && report.rows.length > 0 ? (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-400 mb-2 mt-2">{report.session_dates.length} séance{report.session_dates.length > 1 ? 's' : ''} déjà passée{report.session_dates.length > 1 ? 's' : ''} comptabilisée{report.session_dates.length > 1 ? 's' : ''}</p>
                {report.rows.map(row => (
                  <div key={row.lead_id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 last:border-0" data-testid={`pedagogie-report-row-${row.lead_id}`}>
                    <p className="text-sm text-slate-700 truncate flex-1">{row.full_name}</p>
                    <p className="text-xs text-slate-400 shrink-0">{row.present_count}/{row.total_sessions}</p>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                      row.attendance_rate >= 75 ? 'bg-emerald-100 text-emerald-700' : row.attendance_rate >= 50 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'
                    }`}>
                      {row.attendance_rate}%
                    </span>
                  </div>
                ))}

                {/* Irregular attendance (present some days, absent others) —
                    the early signal for someone about to drop out, as opposed
                    to someone who never showed up at all (not really "at risk",
                    already gone) or who never misses (not at risk either).
                    Split by severity so the whole list isn't one undifferentiated
                    pile — a single missed class reads very differently from
                    missing most of them. */}
                {(() => {
                  const irregular = report.rows.filter(r => r.present_count > 0 && r.present_count < r.total_sessions);
                  const attention = irregular.filter(r => r.attendance_rate >= 75).sort((a, b) => a.attendance_rate - b.attendance_rate);
                  const critique = irregular.filter(r => r.attendance_rate < 75).sort((a, b) => a.attendance_rate - b.attendance_rate);
                  if (irregular.length === 0) return null;

                  const renderRiskRow = (row, tone) => {
                    const expanded = expandedRiskId === row.lead_id;
                    const paid = paidByLead[row.lead_id];
                    return (
                      <div
                        key={row.lead_id}
                        className={`${tone === 'critique' ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'} border rounded-xl p-3 ${isAdmin ? 'cursor-pointer' : ''}`}
                        onClick={() => isAdmin && setExpandedRiskId(expanded ? null : row.lead_id)}
                        data-testid={`pedagogie-at-risk-row-${row.lead_id}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-slate-800 truncate">{row.full_name}</p>
                          <span className={`text-xs font-semibold shrink-0 ${tone === 'critique' ? 'text-red-700' : 'text-amber-700'}`}>{row.present_count}/{row.total_sessions}</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Absent le {row.absences.map(formatDateFr).join(', ')}
                        </p>
                        {isAdmin && expanded && (
                          <p className="text-xs text-slate-700 font-medium mt-2 pt-2 border-t border-slate-200/60" data-testid={`pedagogie-at-risk-paid-${row.lead_id}`}>
                            Payé: {formatAmount(paid || 0)} {marathon.participation_fee > 0 && <>/ {formatAmount(marathon.participation_fee)}</>} HTG
                          </p>
                        )}
                      </div>
                    );
                  };

                  return (
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-4" data-testid="pedagogie-at-risk-section">
                      {critique.length > 0 && (
                        <div>
                          <h4 className="text-xs font-semibold text-red-700 flex items-center gap-1.5 mb-2">
                            <AlertTriangle className="w-3.5 h-3.5" /> Critique — moins de 75% ({critique.length})
                          </h4>
                          <div className="space-y-2">{critique.map(row => renderRiskRow(row, 'critique'))}</div>
                        </div>
                      )}
                      {attention.length > 0 && (
                        <div>
                          <h4 className="text-xs font-semibold text-amber-700 flex items-center gap-1.5 mb-2">
                            <AlertTriangle className="w-3.5 h-3.5" /> Attention — 75 à 99% ({attention.length})
                          </h4>
                          <div className="space-y-2">{attention.map(row => renderRiskRow(row, 'attention'))}</div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Cross-reference: who missed the most recent class AND still
                    owes money — the sharpest, most actionable combination for
                    a follow-up call, independent of the overall attendance-rate
                    tiers above (someone can be "Attention" tier but have paid
                    in full, or vice versa). Admin-only, same as payment data
                    everywhere else on this page. */}
                {isAdmin && (() => {
                  const lastDate = report.session_dates[report.session_dates.length - 1];
                  if (!lastDate) return null;
                  const feeSet = marathon.participation_fee > 0;
                  const flagged = report.rows
                    .filter(r => r.absences.includes(lastDate) && (!feeSet || (paidByLead[r.lead_id] || 0) < marathon.participation_fee))
                    .sort((a, b) => (paidByLead[a.lead_id] || 0) - (paidByLead[b.lead_id] || 0));
                  if (flagged.length === 0) return null;
                  return (
                    <div className="mt-4 pt-4 border-t border-slate-100" data-testid="pedagogie-unpaid-absent-section">
                      <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-2">
                        <Phone className="w-3.5 h-3.5 text-purple-600" /> Absents le {formatDateFr(lastDate)} et pas encore payés totalement ({flagged.length})
                      </h4>
                      <div className="space-y-2">
                        {flagged.map(row => {
                          const paid = paidByLead[row.lead_id] || 0;
                          return (
                            <div key={row.lead_id} className="bg-purple-50 border border-purple-200 rounded-xl p-3" data-testid={`pedagogie-unpaid-absent-row-${row.lead_id}`}>
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-medium text-slate-800 truncate">{row.full_name}</p>
                                <span className="text-xs font-semibold text-purple-700 shrink-0">{row.present_count}/{row.total_sessions}</span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">
                                Payé: {formatAmount(paid)} {feeSet && <>/ {formatAmount(marathon.participation_fee)}</>} HTG
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <p className="text-sm text-slate-400 text-center py-8">Aucune séance passée à comptabiliser pour le moment</p>
            )}
          </div>
        )}
      </div>

      {/* Date chips */}
      <div className="flex items-center gap-2">
        {sessions.length > 0 && (
          <button
            onClick={() => scrollDates(-1)}
            className="shrink-0 w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 hover:bg-emerald-100 flex items-center justify-center"
            data-testid="pedagogie-dates-scroll-left"
            title="Voir les dates précédentes"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        <div ref={datesScrollRef} className="flex-1 flex gap-2 overflow-x-auto pb-1 scroll-smooth">
          {sessions.map(s => (
            <div key={s.date} className="relative shrink-0">
              <button
                onClick={() => setSelectedDate(s.date)}
                data-testid={`pedagogie-date-${s.date}`}
                className={`flex flex-col items-center px-3 py-2 rounded-xl border text-xs font-medium transition-all ${
                  selectedDate === s.date
                    ? 'bg-purple-600 border-purple-600 text-white'
                    : 'bg-white border-slate-200/60 text-slate-600 hover:border-purple-300'
                }`}
              >
                <span>{dayLabel(s.date)}</span>
                <span>{formatDateFr(s.date)}</span>
                {s.type === 'extra' && <span className="text-[10px] opacity-80 mt-0.5">Pratique</span>}
              </button>
              {s.type === 'extra' && (
                <button
                  onClick={() => handleDeleteDate(s.id)}
                  data-testid={`pedagogie-delete-date-${s.date}`}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-400 hover:bg-red-500 text-white flex items-center justify-center"
                  title="Supprimer cette date"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          ))}
          {sessions.length === 0 && (
            <p className="text-sm text-slate-400 py-2">Aucune date de cours pour le moment</p>
          )}
        </div>
        {sessions.length > 0 && (
          <button
            onClick={() => scrollDates(1)}
            className="shrink-0 w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 hover:bg-emerald-100 flex items-center justify-center"
            data-testid="pedagogie-dates-scroll-right"
            title="Voir les dates suivantes"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
        <Button variant="outline" size="icon" className="h-10 w-10 rounded-xl shrink-0" onClick={() => setShowAddDate(true)} data-testid="pedagogie-add-date-btn" title="Ajouter une date de cours pratique">
          <Plus className="w-4 h-4" />
        </Button>
      </div>

      {selectedDate && (
        <>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-slate-500">{presentCount}/{roster.length} présent(s) le {formatDateFr(selectedDate)}</p>
            <div className="flex items-center gap-2 flex-wrap">
              <Select value={rosterStatusFilter} onValueChange={setRosterStatusFilter}>
                <SelectTrigger className="h-8 text-xs rounded-lg w-[170px]" data-testid="pedagogie-presence-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les statuts</SelectItem>
                  <SelectItem value="absent">Absent</SelectItem>
                  <SelectItem value="present">Présent</SelectItem>
                  <SelectItem value="absent_motif">Absent avec motif</SelectItem>
                </SelectContent>
              </Select>
              {isAdmin && (
                <Select value={paymentStatusFilter} onValueChange={setPaymentStatusFilter}>
                  <SelectTrigger className="h-8 text-xs rounded-lg w-[170px]" data-testid="pedagogie-payment-filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Paiement : tous</SelectItem>
                    <SelectItem value="complete">Payé intégralement</SelectItem>
                    <SelectItem value="partial">Payé partiellement</SelectItem>
                    <SelectItem value="none">Rien payé</SelectItem>
                  </SelectContent>
                </Select>
              )}
              {isAdmin && (
                <Button variant="outline" size="sm" className="h-8 text-xs rounded-lg flex items-center gap-1.5 shrink-0" onClick={() => setShowExportDialog(true)} data-testid="pedagogie-export-btn">
                  <Download className="w-3.5 h-3.5" /> Exporter
                </Button>
              )}
              {canManagePresence && (
                <Button variant="outline" size="sm" className="h-8 text-xs rounded-lg flex items-center gap-1.5 shrink-0" onClick={openAddParticipant} data-testid="pedagogie-open-add-participant">
                  <UserPlus className="w-3.5 h-3.5" /> Ajouter des participants
                </Button>
              )}
            </div>
          </div>

          {isAdmin && (
            <div className="grid grid-cols-3 gap-2" data-testid="pedagogie-payment-summary">
              <div className="bg-white rounded-xl border border-slate-200/60 p-3">
                <div className="flex items-center gap-1.5 text-emerald-500"><CheckCircle2 className="w-3.5 h-3.5" /><p className="text-xs">Payé intégral.</p></div>
                <p className="text-xl font-bold text-emerald-600 mt-1">{paymentCounts.complete}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/60 p-3">
                <div className="flex items-center gap-1.5 text-amber-500"><CircleDotDashed className="w-3.5 h-3.5" /><p className="text-xs">Payé partiel.</p></div>
                <p className="text-xl font-bold text-amber-600 mt-1">{paymentCounts.partial}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/60 p-3">
                <div className="flex items-center gap-1.5 text-red-400"><CircleDashed className="w-3.5 h-3.5" /><p className="text-xs">Rien payé</p></div>
                <p className="text-xl font-bold text-red-500 mt-1">{paymentCounts.none}</p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {rosterLoading ? (
              <div className="flex justify-center py-10">
                <div className="w-6 h-6 border-3 border-purple-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <>
                {filteredRoster.map(row => {
                  const meta = STATUS_META[row.attendance_status] || STATUS_META.absent;
                  const StatusIcon = meta.icon;
                  const triggerDisabled = savingId === row.lead_id || !canManagePresence;
                  return (
                    <div
                      key={row.lead_id}
                      className={`w-full flex items-center gap-3 p-4 rounded-2xl border shadow-sm transition-all ${
                        row.attendance_status === 'present' ? 'bg-emerald-50 border-emerald-200'
                          : row.attendance_status === 'absent_motif' ? 'bg-amber-50 border-amber-200'
                          : 'bg-white border-slate-200/60'
                      }`}
                      data-testid={`pedagogie-attendance-row-${row.lead_id}`}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{row.full_name}</p>
                        <span className="flex items-center gap-1 text-xs text-slate-400">
                          <Phone className="w-3 h-3" />{row.phone}
                        </span>
                        {row.attendance_status === 'absent_motif' && row.attendance_reason && (
                          <p className="text-xs text-amber-700 mt-1 italic">"{row.attendance_reason}"</p>
                        )}
                        {isAdmin && (
                          <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full mt-1.5 ${PAYMENT_BADGE_CLASS[getPaymentStatus(row)]}`} data-testid={`pedagogie-payment-badge-${row.lead_id}`}>
                            <Wallet className="w-3 h-3" /> {formatAmount(row.participation_paid)}{marathon.participation_fee > 0 && <> / {formatAmount(marathon.participation_fee)}</>} HTG
                          </span>
                        )}
                      </div>
                      <Popover open={openRowId === row.lead_id} onOpenChange={(open) => setOpenRowId(open ? row.lead_id : null)}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            disabled={triggerDisabled}
                            className={`flex items-center gap-1.5 pl-3 pr-2 py-2 rounded-xl border shrink-0 transition-all disabled:opacity-60 ${meta.badgeClass}`}
                            title={triggerDisabled ? 'Seul un admin ou le Directeur Pédagogique peut modifier la présence' : 'Changer le statut'}
                            data-testid={`pedagogie-status-trigger-${row.lead_id}`}
                          >
                            <StatusIcon className="w-4 h-4" />
                            <span className="text-xs font-semibold">{meta.label}</span>
                            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-56 p-1.5" align="end">
                          <div className="space-y-0.5">
                            {STATUS_ORDER.map(s => {
                              const OptionIcon = STATUS_META[s].icon;
                              const active = row.attendance_status === s;
                              return (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => handleStatusOptionClick(row, s)}
                                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-left transition-colors ${active ? 'bg-slate-100 font-semibold text-slate-800' : 'text-slate-600 hover:bg-slate-50'}`}
                                  data-testid={`pedagogie-status-option-${s}-${row.lead_id}`}
                                >
                                  <OptionIcon className="w-4 h-4 shrink-0" /> {STATUS_META[s].label}
                                </button>
                              );
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                  );
                })}
                {roster.length === 0 && (
                  <div className="text-center py-16 text-slate-400">
                    <GraduationCap className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium">Aucun participant pour ce cours</p>
                  </div>
                )}
                {roster.length > 0 && filteredRoster.length === 0 && (
                  <div className="text-center py-16 text-slate-400">
                    <p className="font-medium">Aucun résultat pour ce filtre</p>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Add practical class date dialog */}
      <Dialog open={showAddDate} onOpenChange={setShowAddDate}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Ajouter une date de cours</DialogTitle>
            <DialogDescription>Pour une séance pratique en dehors des week-ends habituels</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddDate} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-slate-500">Date *</Label>
              <Input type="date" value={newDate} onChange={e => setNewDate(e.target.value)} className="input-field mt-1" data-testid="pedagogie-new-date-input" required />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Libellé (optionnel)</Label>
              <Input value={newLabel} onChange={e => setNewLabel(e.target.value)} className="input-field mt-1" placeholder="Ex: Séance pratique" data-testid="pedagogie-new-date-label" />
            </div>
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowAddDate(false)}>Annuler</Button>
              <Button type="submit" className="btn-primary flex-1" data-testid="pedagogie-new-date-submit">Ajouter</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Promote Inscrit leads to Participant, without leaving this page */}
      <Dialog open={showAddParticipant} onOpenChange={setShowAddParticipant}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Ajouter des participants</DialogTitle>
            <DialogDescription>Personnes inscrites à ce cours, pas encore comptées comme participantes</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              value={participantSearch}
              onChange={e => setParticipantSearch(e.target.value)}
              placeholder="Rechercher par nom ou téléphone..."
              className="input-field pl-9"
              data-testid="pedagogie-participant-search"
              autoFocus
            />
          </div>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {loadingInscrits ? (
              <div className="flex justify-center py-10">
                <div className="w-6 h-6 border-3 border-purple-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : filteredInscritLeads.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-8">{inscritLeads.length === 0 ? 'Aucun inscrit en attente' : 'Aucun résultat'}</p>
            ) : (
              filteredInscritLeads.map(lead => (
                <div key={lead.id} className="flex items-center justify-between gap-3 bg-slate-50 rounded-xl px-3 py-2.5" data-testid={`pedagogie-inscrit-row-${lead.id}`}>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{lead.full_name}</p>
                    <span className="flex items-center gap-1 text-xs text-slate-400">
                      <Phone className="w-3 h-3" />{lead.phone}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    className="btn-primary h-8 text-xs shrink-0 flex items-center gap-1"
                    onClick={() => handlePromote(lead)}
                    disabled={promotingId === lead.id}
                    data-testid={`pedagogie-promote-${lead.id}`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Ajouter
                  </Button>
                </div>
              ))
            )}
          </div>
          <Button type="button" variant="outline" className="w-full h-11 rounded-xl" onClick={() => setShowAddParticipant(false)}>Fermer</Button>
        </DialogContent>
      </Dialog>

      {/* Export de la liste filtrée (présence + paiement) */}
      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Exporter la liste</DialogTitle>
            <DialogDescription>Exporte exactement la liste filtrée ci-dessus ({filteredRoster.length} résultat(s))</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500 mb-1.5 block">Format</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={exportFormat === 'pdf' ? 'default' : 'outline'}
                className={`flex-1 h-9 rounded-lg ${exportFormat === 'pdf' ? 'btn-primary' : ''}`}
                onClick={() => setExportFormat('pdf')}
                data-testid="pedagogie-export-format-pdf"
              >
                PDF
              </Button>
              <Button
                type="button"
                variant={exportFormat === 'csv' ? 'default' : 'outline'}
                className={`flex-1 h-9 rounded-lg ${exportFormat === 'csv' ? 'btn-primary' : ''}`}
                onClick={() => setExportFormat('csv')}
                data-testid="pedagogie-export-format-csv"
              >
                CSV
              </Button>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowExportDialog(false)}>Annuler</Button>
            <Button type="button" className="btn-primary flex-1" onClick={handleExportRoster} data-testid="pedagogie-export-confirm">Exporter</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Motif requis avant de pouvoir enregistrer "Absent avec motif" */}
      <Dialog open={!!reasonDialogRow} onOpenChange={(open) => !open && setReasonDialogRow(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Absent avec motif</DialogTitle>
            <DialogDescription>{reasonDialogRow?.full_name}</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500">Motif *</Label>
            <Input
              value={reasonDraft}
              onChange={e => setReasonDraft(e.target.value)}
              className="input-field mt-1"
              placeholder="Ex: Maladie, voyage..."
              data-testid="pedagogie-reason-input"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setReasonDialogRow(null)}>Annuler</Button>
            <Button type="button" className="btn-primary flex-1" onClick={handleConfirmReason} disabled={savingReason} data-testid="pedagogie-reason-confirm">
              {savingReason ? 'Enregistrement...' : 'Confirmer'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
