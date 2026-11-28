import jsPDF from 'jspdf';
import { PROGRAM_TEMPLATES } from './programTemplates';

// Brand colors: the leaf green used on the certificate templates, plus the
// emerald tone used everywhere else in the app's own UI.
const BRAND_GREEN = '#059669';
const BRAND_GREEN_LIGHT = '#7ED956';
const BRAND_DARK = '#1e293b';
const SLOGAN = 'Edike Tèt Ou Pou Yon Pi Bèl Avni';
const CONTACT_PHONE = '+509 4873 1450';
const CONTACT_EMAIL = 'panaceeeducation@gmail.com';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

async function loadLogoDataUrl() {
  try {
    const img = await loadImage('/logo-panacee.png');
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 500;
    canvas.height = img.naturalHeight || 500;
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

// "Semaine 1, Samedi — content..." -> { week: 1, day: 'Samedi', content: '...' }
function parseTopic(title) {
  const m = title.match(/^Semaine (\d+),\s*([^—]+)—\s*(.*)$/s);
  if (!m) return { week: null, day: '', content: title };
  return { week: Number(m[1]), day: m[2].trim(), content: m[3].trim() };
}

function groupByWeek(topics) {
  const weeks = new Map();
  topics.forEach(t => {
    const parsed = parseTopic(t.title);
    const key = parsed.week ?? 0;
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(parsed);
  });
  return [...weeks.entries()].sort((a, b) => a[0] - b[0]);
}

export async function buildProgrammePdf({ formation, curso }) {
  const template = PROGRAM_TEMPLATES[formation];
  if (!template) throw new Error(`Aucun programme enregistré pour "${formation}"`);

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;
  const lineH = 4.3;

  const logoDataUrl = await loadLogoDataUrl();
  let page = 1;

  // This document is meant to be printed, not just viewed on screen — most
  // home/office printers can't deposit ink all the way to the paper edge, so
  // nothing (the color band, text) touches the true edge; everything stays
  // a few mm in from every side.
  const drawChrome = () => {
    pdf.setFillColor(BRAND_GREEN);
    pdf.roundedRect(8, 8, pageW - 16, 6, 1.5, 1.5, 'F');
    pdf.setFontSize(7.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor('#94a3b8');
    pdf.text(`Panacée Éducation  ·  ${CONTACT_PHONE}  ·  ${CONTACT_EMAIL}`, marginX, pageH - 10);
  };

  const newPage = () => {
    pdf.addPage();
    page += 1;
    drawChrome();
    return 22;
  };

  // --- Cover page ---
  drawChrome();
  let y = 30;
  if (logoDataUrl) {
    // The logo image already carries the "PANACÉE Éducation" wordmark below
    // its mark, so no separate title text is drawn here — just the slogan.
    // Its real aspect ratio (trimmed, transparent background) is ~186:218.
    const logoW = 42;
    const logoH = logoW * (218 / 186);
    pdf.addImage(logoDataUrl, 'PNG', (pageW - logoW) / 2, y, logoW, logoH);
    y += logoH + 6;
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(22);
    pdf.setTextColor(BRAND_DARK);
    pdf.text('PANACÉE ÉDUCATION', pageW / 2, y, { align: 'center' });
    y += 14;
  }
  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(10.5);
  pdf.setTextColor(BRAND_GREEN);
  pdf.text(SLOGAN, pageW / 2, y, { align: 'center' });
  y += 18;

  pdf.setDrawColor(BRAND_GREEN_LIGHT);
  pdf.setLineWidth(0.7);
  pdf.line(marginX, y, pageW - marginX, y);
  y += 20;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(24);
  pdf.setTextColor(BRAND_DARK);
  pdf.text('Programme de formation', pageW / 2, y, { align: 'center' });
  y += 13;
  pdf.setFontSize(19);
  pdf.setTextColor(BRAND_GREEN);
  pdf.text(formation, pageW / 2, y, { align: 'center' });
  y += 14;

  if (curso) {
    const details = [
      curso.duracao_semanas_padrao ? `${curso.duracao_semanas_padrao} semaines` : null,
      (curso.horas_sabado_padrao || curso.horas_domingo_padrao)
        ? `Samedi ${curso.horas_sabado_padrao || 0}h · Dimanche ${curso.horas_domingo_padrao || 0}h` : null,
    ].filter(Boolean).join('   —   ');
    if (details) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      pdf.setTextColor('#475569');
      pdf.text(details, pageW / 2, y, { align: 'center' });
      y += 9;
    }
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(BRAND_GREEN);
  pdf.text(`${CONTACT_PHONE}   ·   ${CONTACT_EMAIL}`, pageW / 2, y, { align: 'center' });

  // --- Content pages, grouped by week ---
  y = newPage();
  const weeks = groupByWeek(template);

  weeks.forEach(([weekNum, entries]) => {
    if (y > pageH - 40) y = newPage();
    pdf.setFillColor(BRAND_GREEN);
    pdf.roundedRect(marginX, y - 6.5, 42, 9, 2, 2, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor('#ffffff');
    pdf.text(weekNum ? `SEMAINE ${weekNum}` : 'PROGRAMME', marginX + 21, y - 1.2, { align: 'center' });
    y += 10;

    entries.forEach(entry => {
      const lines = pdf.setFont('helvetica', 'normal').setFontSize(9.5).splitTextToSize(entry.content, contentW - 4);
      const dayH = entry.day ? 5 : 0;
      const needed = dayH + lines.length * lineH + 4;
      if (y + needed > pageH - 18) y = newPage();

      if (entry.day) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(BRAND_GREEN);
        pdf.text(entry.day, marginX + 2, y);
        y += dayH;
      }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(BRAND_DARK);
      pdf.text(lines, marginX + 2, y);
      y += lines.length * lineH + 4;
    });
    y += 4;
  });

  // Page numbers, now that the total is known.
  for (let i = 1; i <= page; i++) {
    pdf.setPage(i);
    pdf.setFontSize(8);
    pdf.setTextColor('#94a3b8');
    pdf.text(`${i} / ${page}`, pageW - marginX, pageH - 10, { align: 'right' });
  }

  return pdf;
}
