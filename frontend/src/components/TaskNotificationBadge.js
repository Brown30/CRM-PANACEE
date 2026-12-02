import { useAuth } from '@/contexts/AuthContext';

// A loud, hard-to-miss badge for "you have tasks you haven't seen yet" —
// shown wherever a person might reach Productivité from (the module
// chooser's own card, and every other module's "Changer de module" button),
// not just once they're already inside that module. The parent element
// needs `relative` positioning for this to anchor correctly.
export default function TaskNotificationBadge() {
  const { newTasksCount } = useAuth();
  if (!newTasksCount) return null;
  return (
    <span
      className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white animate-pulse"
      data-testid="task-notification-badge"
    >
      {newTasksCount > 9 ? '9+' : newTasksCount}
    </span>
  );
}
