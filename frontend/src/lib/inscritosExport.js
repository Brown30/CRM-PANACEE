import jsPDF from 'jspdf';

// Simple table renderer (no autotable dependency): draws a header row and
// striped body rows, paginating automatically when content overflows a page.
export function buildInscritosListPdf({ title, subtitle, rows, showVendeur, showTag }) {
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

  // Fixed widths regardless of which optional columns are active (rather
  // than stretching to fill the page) — simpler, and the worst case (both
  // Vendeur and Tag shown) still comfortably fits the landscape page.
  const columns = [
    { key: '_idx', label: '#', width: 28 },
    { key: 'full_name', label: 'Nom complet', width: 145 },
    { key: 'address', label: 'Adresse', width: 175 },
    { key: 'phone', label: 'Téléphone', width: 100 },
    { key: 'payment_method', label: 'Mode de paiement', width: 115 },
    ...(showVendeur ? [{ key: 'vendeur_name', label: 'Vendeur', width: 95 }] : []),
    ...(showTag ? [{ key: 'status', label: 'Tag', width: 80 }] : []),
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

  // Normalize whitespace first (some records have odd spacing/characters).
  // Truncate directly against getTextWidth with a safety margin — splitTextToSize
  // was tried here first, but for a single unbroken token (no spaces to break on,
  // e.g. a phone number with no internal spaces) it returns one "line" even when
  // that line is wider than maxWidth, so the width was never actually checked.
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
    pdf.text('Aucun résultat', startX + 6, y + 16);
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text(`${rows.length} résultat(s)`, margin, pageHeight - 16);

  return pdf;
}

const csvEscape = (value) => {
  const str = String(value ?? '');
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

// Same rows/columns as the PDF above, as a CSV string — kept as a plain
// string builder (no library) since the format is this simple.
export function buildInscritosListCsv({ rows, showVendeur, showTag }) {
  const columns = [
    { key: 'full_name', label: 'Nom complet' },
    { key: 'address', label: 'Adresse' },
    { key: 'phone', label: 'Téléphone' },
    { key: 'payment_method', label: 'Mode de paiement' },
    ...(showVendeur ? [{ key: 'vendeur_name', label: 'Vendeur' }] : []),
    ...(showTag ? [{ key: 'status', label: 'Tag' }] : []),
  ];
  const lines = [
    columns.map(c => csvEscape(c.label)).join(','),
    ...rows.map(row => columns.map(c => csvEscape(row[c.key])).join(',')),
  ];
  return lines.join('\r\n');
}

// A leading BOM so Excel (including a French Windows install) opens the
// file as UTF-8 instead of mangling accented characters.
export function downloadCsvFile(content, filename) {
  const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
