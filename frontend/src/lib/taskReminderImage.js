import { formatDateFr } from '@/lib/finance';
import { slugifyFileName } from '@/lib/certificate';

// A single-task reminder card, meant to be sent by WhatsApp/SMS to someone
// who hasn't gone into the app yet — so the reminder already carries the
// task itself, not just "go check the app".
export function downloadTaskReminderImage(task) {
  const width = 700;
  const padding = 32;
  let height = 230;
  if (task.description) height += 50;
  if (task.due_date) height += 36;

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
  ctx.fillRect(0, 0, width, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Panacée Éducation — Nouvelle tâche', padding, 40);

  let y = 104;
  ctx.fillStyle = '#64748b';
  ctx.font = '13px sans-serif';
  ctx.fillText('Assignée à', padding, y);
  y += 26;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(task.assigned_to_name || '', padding, y);
  y += 38;

  // Card around the task itself
  const cardTop = y - 24;
  let cardHeight = 70;
  if (task.description) cardHeight += 50;
  if (task.due_date) cardHeight += 36;
  ctx.fillStyle = '#eef2ff';
  ctx.strokeStyle = '#c7d2fe';
  ctx.lineWidth = 1.5;
  const r = 12;
  ctx.beginPath();
  ctx.moveTo(padding - 16 + r, cardTop);
  ctx.arcTo(width - padding + 16, cardTop, width - padding + 16, cardTop + cardHeight, r);
  ctx.arcTo(width - padding + 16, cardTop + cardHeight, padding - 16, cardTop + cardHeight, r);
  ctx.arcTo(padding - 16, cardTop + cardHeight, padding - 16, cardTop, r);
  ctx.arcTo(padding - 16, cardTop, width - padding + 16, cardTop, r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  y += 6;
  ctx.fillStyle = '#312e81';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText(task.title, padding, y);
  y += 30;

  if (task.due_date) {
    ctx.fillStyle = '#4338ca';
    ctx.font = '14px sans-serif';
    ctx.fillText(`Échéance : ${formatDateFr(task.due_date)}${task.due_time ? ` à ${task.due_time}` : ''}`, padding, y);
    y += 30;
  }

  if (task.description) {
    ctx.fillStyle = '#475569';
    ctx.font = '13px sans-serif';
    const maxWidth = width - padding * 2;
    const words = task.description.split(' ');
    let line = '';
    const lines = [];
    words.forEach(w => {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
      else line = test;
    });
    if (line) lines.push(line);
    lines.slice(0, 2).forEach(l => { ctx.fillText(l, padding, y); y += 20; });
  }

  // Reminder footer
  const footerY = height - 38;
  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(0, footerY - 24, width, 62);
  ctx.fillStyle = '#92400e';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    "N'oubliez pas de mettre à jour le statut de vos tâches dans le système.",
    width / 2, footerY
  );
  ctx.textAlign = 'left';

  canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Tache_${slugifyFileName(task.assigned_to_name || 'rappel')}.png`;
    a.click();
    URL.revokeObjectURL(url);
  });
}
