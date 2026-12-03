import jsPDF from 'jspdf';

// Same manual header+striped-rows table renderer used for the inscritos list
// (see inscritosExport.js), sized for a simple 3-column payment breakdown
// instead: name, amount paid, amount still owed.
export function buildPaymentsTablePdf({ title, subtitle, rows, totalPaid, totalMissing, formatAmount, showStatus = false }) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 40;
  let y = margin;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(30, 41, 59);
  pdf.text(title, margin, y);
  y += 20;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  pdf.text(subtitle, margin, y);
  y += 22;

  const columns = [
    { key: '_idx', label: '#', width: 30 },
    { key: 'full_name', label: 'Nom complet', width: showStatus ? 220 : 280 },
    ...(showStatus ? [{ key: 'status', label: 'Statut', width: 90 }] : []),
    { key: 'paid', label: 'Payé (HTG)', width: 100 },
    { key: 'missing', label: 'Reste à payer (HTG)', width: showStatus ? 75 : 105 },
  ];

  const tableWidth = columns.reduce((s, c) => s + c.width, 0);
  const startX = margin;
  const rowHeight = 22;
  const headerHeight = 24;

  const drawHeader = () => {
    pdf.setFillColor(16, 185, 129);
    pdf.rect(startX, y, tableWidth, headerHeight, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    let x = startX;
    columns.forEach(col => {
      pdf.text(col.label, x + 6, y + headerHeight - 8);
      x += col.width;
    });
    y += headerHeight;
  };

  const truncate = (text, maxWidth) => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const safeWidth = maxWidth * 0.92;
    if (pdf.getTextWidth(clean) <= safeWidth) return clean;
    let t = clean;
    while (t.length > 1 && pdf.getTextWidth(t + '…') > safeWidth) t = t.slice(0, -1);
    return t + '…';
  };

  drawHeader();
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);

  rows.forEach((row, i) => {
    if (y + rowHeight > pageHeight - margin) {
      pdf.addPage();
      y = margin;
      drawHeader();
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
    }
    if (i % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(startX, y, tableWidth, rowHeight, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(startX, y, tableWidth, rowHeight);
    pdf.setTextColor(30, 41, 59);
    let x = startX;
    columns.forEach(col => {
      const value = col.key === '_idx' ? String(i + 1) : row[col.key];
      pdf.text(truncate(value, col.width - 12), x + 6, y + rowHeight - 7);
      if (x > startX) pdf.line(x, y, x, y + rowHeight);
      x += col.width;
    });
    y += rowHeight;
  });

  if (rows.length === 0) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(10);
    pdf.setTextColor(148, 163, 184);
    pdf.text('Aucun participant', startX + 6, y + 16);
    y += 24;
  }

  y += 16;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(30, 41, 59);
  pdf.text(`Total payé: ${formatAmount(totalPaid)} HTG`, margin, y);
  y += 18;
  pdf.text(`Total restant à payer: ${formatAmount(totalMissing)} HTG`, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text(`${rows.length} participant(s)`, margin, pageHeight - 16);

  return pdf;
}

// The complete roster export: every enrolled person (not just those who've
// shown up yet), with the registration fee, the participation amount paid,
// and their combined total — landscape, like the inscritos list, since it
// carries an extra column.
export function buildFullPaymentsTablePdf({ title, subtitle, rows, totalInscription, totalParticipation, totalGeneral, formatAmount }) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 40;
  let y = margin;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(30, 41, 59);
  pdf.text(title, margin, y);
  y += 20;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  pdf.text(subtitle, margin, y);
  y += 22;

  const columns = [
    { key: '_idx', label: '#', width: 30 },
    { key: 'full_name', label: 'Nom complet', width: 220 },
    { key: 'vendeur_name', label: 'Vendeur', width: 140 },
    { key: 'inscription_fee', label: "Frais d'inscription (HTG)", width: 140 },
    { key: 'participation_paid', label: 'Frais de participation (HTG)', width: 150 },
    { key: 'total', label: 'Total (HTG)', width: 110 },
  ];

  const tableWidth = columns.reduce((s, c) => s + c.width, 0);
  const startX = margin;
  const rowHeight = 22;
  const headerHeight = 24;

  const drawHeader = () => {
    pdf.setFillColor(16, 185, 129);
    pdf.rect(startX, y, tableWidth, headerHeight, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    let x = startX;
    columns.forEach(col => {
      pdf.text(col.label, x + 6, y + headerHeight - 8);
      x += col.width;
    });
    y += headerHeight;
  };

  const truncate = (text, maxWidth) => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const safeWidth = maxWidth * 0.92;
    if (pdf.getTextWidth(clean) <= safeWidth) return clean;
    let t = clean;
    while (t.length > 1 && pdf.getTextWidth(t + '…') > safeWidth) t = t.slice(0, -1);
    return t + '…';
  };

  drawHeader();
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);

  rows.forEach((row, i) => {
    if (y + rowHeight > pageHeight - margin) {
      pdf.addPage();
      y = margin;
      drawHeader();
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
    }
    if (i % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(startX, y, tableWidth, rowHeight, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(startX, y, tableWidth, rowHeight);
    pdf.setTextColor(30, 41, 59);
    let x = startX;
    columns.forEach(col => {
      const value = col.key === '_idx' ? String(i + 1) : row[col.key];
      pdf.text(truncate(value, col.width - 12), x + 6, y + rowHeight - 7);
      if (x > startX) pdf.line(x, y, x, y + rowHeight);
      x += col.width;
    });
    y += rowHeight;
  });

  if (rows.length === 0) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(10);
    pdf.setTextColor(148, 163, 184);
    pdf.text('Aucun inscrit', startX + 6, y + 16);
    y += 24;
  }

  y += 16;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(30, 41, 59);
  pdf.text(`Total inscription: ${formatAmount(totalInscription)} HTG`, margin, y);
  y += 18;
  pdf.text(`Total participation: ${formatAmount(totalParticipation)} HTG`, margin, y);
  y += 18;
  pdf.text(`Total général: ${formatAmount(totalGeneral)} HTG`, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text(`${rows.length} inscrit(s)`, margin, pageHeight - 16);

  return pdf;
}

// Same 3/4-column payment table as buildPaymentsTablePdf, drawn onto a
// <canvas> instead (no extra dependency — plain Canvas 2D) so it can be
// shared as a PNG, e.g. over WhatsApp, where a PDF is more friction than a
// photo. Returns a data URL; the caller triggers the actual download.
export function buildPaymentsTableImage({ title, subtitle, rows, totalPaid, totalMissing, formatAmount, showStatus = false }) {
  const columns = [
    { key: '_idx', label: '#', width: 40 },
    { key: 'full_name', label: 'Nom complet', width: showStatus ? 260 : 340 },
    ...(showStatus ? [{ key: 'status', label: 'Statut', width: 110 }] : []),
    { key: 'paid', label: 'Payé (HTG)', width: 130 },
    { key: 'missing', label: 'Reste à payer (HTG)', width: showStatus ? 110 : 150 },
  ];
  const tableWidth = columns.reduce((s, c) => s + c.width, 0);
  const rowHeight = 32;
  const headerHeight = 36;
  const margin = 30;
  const topHeight = 70;
  const footerHeight = 76;
  const scale = 2; // crisper text on retina/zoomed viewing

  const canvasWidth = tableWidth + margin * 2;
  const canvasHeight = topHeight + headerHeight + rowHeight * Math.max(rows.length, 1) + footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth * scale;
  canvas.height = canvasHeight * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  let y = margin;
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
  ctx.fillText(title, margin, y + 18);
  y += 30;
  ctx.fillStyle = '#64748b';
  ctx.font = '13px Helvetica, Arial, sans-serif';
  ctx.fillText(subtitle, margin, y + 10);
  y += 26;

  const truncate = (text, maxWidth) => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const safeWidth = maxWidth - 16;
    if (ctx.measureText(clean).width <= safeWidth) return clean;
    let t = clean;
    while (t.length > 1 && ctx.measureText(t + '…').width > safeWidth) t = t.slice(0, -1);
    return t + '…';
  };

  const drawHeader = () => {
    ctx.fillStyle = '#10b981';
    ctx.fillRect(margin, y, tableWidth, headerHeight);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px Helvetica, Arial, sans-serif';
    let x = margin;
    columns.forEach(col => {
      ctx.fillText(col.label, x + 8, y + headerHeight - 13);
      x += col.width;
    });
    y += headerHeight;
  };

  drawHeader();
  ctx.font = '12px Helvetica, Arial, sans-serif';

  rows.forEach((row, i) => {
    if (i % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(margin, y, tableWidth, rowHeight);
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(margin, y, tableWidth, rowHeight);
    ctx.fillStyle = '#1e293b';
    let x = margin;
    columns.forEach(col => {
      const value = col.key === '_idx' ? String(i + 1) : row[col.key];
      ctx.fillText(truncate(value, col.width), x + 8, y + rowHeight - 11);
      if (x > margin) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowHeight);
        ctx.strokeStyle = '#e2e8f0';
        ctx.stroke();
      }
      x += col.width;
    });
    y += rowHeight;
  });

  if (rows.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'italic 13px Helvetica, Arial, sans-serif';
    ctx.fillText('Aucun participant', margin + 8, y + 20);
    y += rowHeight;
  }

  y += 24;
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px Helvetica, Arial, sans-serif';
  ctx.fillText(`Total payé: ${formatAmount(totalPaid)} HTG`, margin, y);
  y += 20;
  ctx.fillText(`Total restant à payer: ${formatAmount(totalMissing)} HTG`, margin, y);
  y += 20;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px Helvetica, Arial, sans-serif';
  ctx.fillText(`${rows.length} participant(s)`, margin, y);

  return canvas.toDataURL('image/png');
}

// Triggers a browser download for a data URL (image export's PNG) without
// pulling in a file-saving library — the same trick a plain <a download>
// link does, just without needing the element to live in the page. Works on
// desktop browsers; most mobile browsers just open the image instead of
// saving it, which is why shareOrDownloadDataUrl below exists.
export function downloadDataUrl(dataUrl, filename) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// On a phone, "share this image" means the native share sheet (WhatsApp,
// Messages...) — a plain <a download> link on a data: URL doesn't trigger
// that there, it just opens the image. Where the Web Share API supports
// files (most mobile browsers), this hands the image straight to it;
// everywhere else (desktop browsers mainly) it falls back to the download.
export async function shareOrDownloadDataUrl(dataUrl, filename, { title } = {}) {
  let shareAttempted = false;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], filename, { type: blob.type || 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      shareAttempted = true;
      await navigator.share({ files: [file], title: title || filename });
      return;
    }
  } catch {
    // Cancelling the native share sheet also lands here (AbortError) — in
    // that case the person made a choice, so don't force a download on top.
    if (shareAttempted) return;
  }
  downloadDataUrl(dataUrl, filename);
}
