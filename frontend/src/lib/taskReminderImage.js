import { formatDateFr } from '@/lib/finance';
import { slugifyFileName } from '@/lib/certificate';

// One image listing every one of this person's pending tasks — meant to be
// sent by WhatsApp/SMS to someone who hasn't gone into the app yet, so the
// reminder already carries their whole to-do list, not just "go check the
// app" (and not one image per task, which would just spam them).
// Returns { dataUrl, filename } so the caller can preview it before the
// manager decides to actually download it — building it never saves
// anything on its own.
export function buildTaskListReminderImage(personName, tasks) {
  const width = 720;
  const padding = 32;
  const headerHeight = 112;
  const footerHeight = 64;

  const truncate = (ctx, text, maxWidth) => {
    let t = text || '';
    while (t.length > 0 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -1);
    return t.length < (text || '').length ? `${t}…` : t;
  };

  // Each row's height just depends on whether it has a due date to show.
  const rows = tasks.map(t => ({ task: t, height: t.due_date ? 76 : 56 }));
  const listHeight = rows.reduce((s, r) => s + r.height, 0) || 56;
  const height = headerHeight + listHeight + footerHeight + padding;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Header band
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, '#4f46e5');
  grad.addColorStop(1, '#7c3aed');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Panacée Éducation — Tâches en attente', padding, 42);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(personName || '', padding, 76);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#e0e7ff';
  ctx.fillText(`${tasks.length} tâche${tasks.length > 1 ? 's' : ''} en attente`, padding, 98);

  let y = headerHeight + 8;
  rows.forEach(({ task, height: rowH }, i) => {
    if (i % 2 === 1) {
      ctx.fillStyle = '#eef2ff';
      ctx.fillRect(padding - 12, y - 4, width - (padding - 12) * 2, rowH - 10);
    }
    ctx.fillStyle = '#312e81';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(truncate(ctx, task.title, width - padding * 2), padding, y + 18);
    if (task.due_date) {
      ctx.fillStyle = '#4338ca';
      ctx.font = '13px sans-serif';
      ctx.fillText(`Échéance : ${formatDateFr(task.due_date)}${task.due_time ? ` à ${task.due_time}` : ''}`, padding, y + 40);
    }
    y += rowH;
  });

  // Reminder footer
  const footerY = height - footerHeight / 2 - 8;
  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(0, height - footerHeight, width, footerHeight);
  ctx.fillStyle = '#92400e';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    "N'oubliez pas de mettre à jour le statut de vos tâches dans le système.",
    width / 2, footerY
  );
  ctx.textAlign = 'left';

  return {
    dataUrl: canvas.toDataURL('image/png'),
    filename: `Taches_${slugifyFileName(personName || 'rappel')}.png`,
  };
}
