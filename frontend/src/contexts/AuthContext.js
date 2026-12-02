import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api as supabaseApi } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem('panacee_token'));
  const [selectedMarathon, setSelectedMarathon] = useState(() => {
    const saved = localStorage.getItem('panacee_marathon');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(true);

  // We expose the supersonic shim under the same name `api`
  const axiosInstance = supabaseApi;

  const checkAuth = useCallback(async () => {
    if (!token) { setLoading(false); return; }
    try {
      const { data } = await axiosInstance.get('/auth/me');
      setUser(data.user);
    } catch {
      localStorage.removeItem('panacee_token');
      localStorage.removeItem('panacee_user_id');
      setToken(null);
      setUser(null);
    }
    setLoading(false);
  }, [token, axiosInstance]);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  const login = async (code) => {
    const { data } = await axiosInstance.post('/auth/login', { code });
    localStorage.setItem('panacee_token', data.token);
    localStorage.setItem('panacee_user_id', data.user.id);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    localStorage.removeItem('panacee_token');
    localStorage.removeItem('panacee_marathon');
    localStorage.removeItem('panacee_user_id');
    setToken(null);
    setUser(null);
    setSelectedMarathon(null);
  };

  // Lets a page with an unsaved draft (e.g. editing a méthodologie) hold off
  // a marathon switch — switching navigates away from /methodologie (and
  // most other pages), unmounting whatever local edit state was there with
  // no warning otherwise. A page opts in via setHasUnsavedChanges(true) while
  // dirty and clears it on save/cancel; nothing changes for pages that never call it.
  const hasUnsavedChangesRef = useRef(false);
  const setHasUnsavedChanges = useCallback((value) => { hasUnsavedChangesRef.current = value; }, []);

  const selectMarathon = (marathon) => {
    if (hasUnsavedChangesRef.current) {
      const confirmed = window.confirm('Vous avez des modifications non enregistrées sur cette page. Elles seront perdues si vous changez de marathon maintenant. Continuer ?');
      if (!confirmed) return false;
    }
    hasUnsavedChangesRef.current = false;
    setSelectedMarathon(marathon);
    localStorage.setItem('panacee_marathon', JSON.stringify(marathon));
    return true;
  };

  const isAdmin = user?.role === 'admin_principal' || user?.role === 'admin_secondary';
  const isAdminPrincipal = user?.role === 'admin_principal';
  const isPedagogia = user?.role === 'pedagogia';
  const isProfesseur = user?.role === 'professeur';
  // Directeur Pédagogique et disciplinaire: oversees both Présence and
  // Programme across all courses, on top of (not instead of) the professeurs'
  // own responsibility for their course's Programme.
  const isDirecteurPedagogique = user?.role === 'directeur_pedagogique';
  const canManageAttendance = isAdmin || !!user?.can_manage_attendance;
  const canManagePayments = isAdmin || !!user?.can_manage_payments;
  // Finance access is a standalone grant, not implied by admin_secondary/vendeur/
  // pedagogia roles — only admin_principal has it by default, everyone else needs
  // it turned on explicitly.
  const canAccessFinance = isAdminPrincipal || !!user?.can_access_finance;
  // Pédagogie et Contrôle is an operational module like attendance/payments
  // (both admin roles get it for free), plus the pedagogia role itself, plus
  // whoever else is explicitly granted the flag (e.g. a vendeur helping out).
  const canAccessPedagogie = isAdmin || isPedagogia || isDirecteurPedagogique || !!user?.can_access_pedagogie;
  // Marking/unmarking presence in the Pédagogie module's Présence page: besides
  // the admins, only the Directeur Pédagogique can touch it — a plain pedagogia
  // grant only gets read access there (see PresenceCourseDetailPage).
  const canManagePresence = isAdmin || isDirecteurPedagogique;
  // Read-only window into the commercial side (all vendors' leads, dashboard,
  // ranking) for someone like a professeur acting as a general coordinator —
  // never implies any write/edit/transfer right there, those stay admin-only.
  const canViewCommercial = isAdmin || !!user?.can_view_commercial;
  // Tâches (Panacée Productivity Tracking): who can create/assign tasks and
  // approve completions. Everyone with a login still sees their own tasks —
  // this flag only gates the creation/approval side.
  const canManageTasks = isAdminPrincipal || !!user?.can_manage_tasks;

  // How many of this person's tasks were created since they last opened
  // Productivité — shown as a badge from anywhere in the app (not just
  // inside that module), so assigning someone a task is noticeable even if
  // they're working in a completely different module right now.
  const [newTasksCount, setNewTasksCount] = useState(0);

  const refreshNewTasksCount = useCallback(async () => {
    if (!user) { setNewTasksCount(0); return; }
    try {
      const { data } = await axiosInstance.get('/tasks', { params: { assigned_to: user.id } });
      const lastSeen = user.tasks_last_seen_at ? new Date(user.tasks_last_seen_at) : null;
      const count = (data.tasks || []).filter(t => !lastSeen || new Date(t.created_at) > lastSeen).length;
      setNewTasksCount(count);
    } catch { /* the badge is best-effort, never worth surfacing an error for */ }
  }, [user, axiosInstance]);

  useEffect(() => { refreshNewTasksCount(); }, [refreshNewTasksCount]);

  // Called once the person actually opens Productivité — clears the badge
  // immediately and persists the timestamp so it stays cleared on reload.
  const markTasksSeen = useCallback(async () => {
    if (!user) return;
    const now = new Date().toISOString();
    try {
      await axiosInstance.put(`/users/${user.id}`, { tasks_last_seen_at: now });
      setUser(prev => (prev ? { ...prev, tasks_last_seen_at: now } : prev));
      setNewTasksCount(0);
    } catch { /* ignore — worst case the badge reappears next time */ }
  }, [user, axiosInstance]);

  // Same idea as newTasksCount, for documents shared with this person — a
  // red badge visible from any module, cleared once they actually open
  // Documents.
  const [newDocumentSharesCount, setNewDocumentSharesCount] = useState(0);

  const refreshNewDocumentSharesCount = useCallback(async () => {
    if (!user) { setNewDocumentSharesCount(0); return; }
    try {
      const { data } = await axiosInstance.get('/document-shares', { params: { shared_with: user.id } });
      setNewDocumentSharesCount((data.shares || []).filter(s => !s.seen_at).length);
    } catch { /* the badge is best-effort, never worth surfacing an error for */ }
  }, [user, axiosInstance]);

  useEffect(() => { refreshNewDocumentSharesCount(); }, [refreshNewDocumentSharesCount]);

  // Called once the person actually opens Documents — clears the badge
  // immediately; each share row carries its own seen_at, so no extra column
  // on `users` is needed for this one.
  const markDocumentSharesSeen = useCallback(async () => {
    if (!user) return;
    try {
      await axiosInstance.post('/document-shares/mark-seen', { user_id: user.id });
      setNewDocumentSharesCount(0);
    } catch { /* ignore — worst case the badge reappears next time */ }
  }, [user, axiosInstance]);

  return (
    <AuthContext.Provider value={{
      user, token, loading, login, logout,
      selectedMarathon, selectMarathon, setHasUnsavedChanges,
      api: axiosInstance, isAdmin, isAdminPrincipal, isPedagogia, isProfesseur, isDirecteurPedagogique, canManageAttendance, canManagePayments, canAccessFinance, canAccessPedagogie, canManagePresence, canViewCommercial, canManageTasks,
      newTasksCount, refreshNewTasksCount, markTasksSeen,
      newDocumentSharesCount, refreshNewDocumentSharesCount, markDocumentSharesSeen
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
