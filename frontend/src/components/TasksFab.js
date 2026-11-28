import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { ListChecks } from 'lucide-react';

// Tasks live outside every role's own menu on purpose — everyone reaches it
// the same way, through this floating entry point, regardless of which
// module (CRM, Finance, Pédagogie, mon-programme...) they're currently in.
export default function TasksFab() {
  const { api, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingCount, setPendingCount] = useState(0);

  const fetchCount = useCallback(async () => {
    if (!user) return;
    try {
      const { data } = await api.get('/tasks', { params: { assigned_to: user.id, status: 'pending' } });
      setPendingCount((data.tasks || []).length);
    } catch { /* silent — this is just a badge */ }
  }, [api, user]);

  useEffect(() => { fetchCount(); }, [fetchCount, location.pathname]);

  if (!user || location.pathname === '/taches' || location.pathname === '/login') return null;

  return (
    <button
      onClick={() => navigate('/taches')}
      className="fixed bottom-5 right-5 z-40 w-14 h-14 rounded-full bg-indigo-600 hover:bg-indigo-700 shadow-lg flex items-center justify-center transition-all hover:scale-105"
      data-testid="tasks-fab"
    >
      <ListChecks className="w-5 h-5 text-white" />
      {pendingCount > 0 && (
        <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center" data-testid="tasks-fab-badge">
          {pendingCount > 9 ? '9+' : pendingCount}
        </span>
      )}
    </button>
  );
}
