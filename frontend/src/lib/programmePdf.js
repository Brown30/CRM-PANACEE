import jsPDF from 'jspdf';
import { PROGRAM_TEMPLATES } from './programTemplates';

// Brand colors: the leaf green used on the certificate templates, plus the
// emerald tone used everywhere else in the app's own UI.
const BRAND_GREEN = '#059669';
const BRAND_GREEN_LIGHT = '#7ED956';
const BRAND_GREEN_SOFT = '#ECFDF5';
const CARD_BG = '#F8FAFC';
const BRAND_DARK = '#1e293b';
const MUTED = '#64748b';
const SLOGAN = 'Edike Tèt Ou Pou Yon Pi Bèl Avni';
const CONTACT_PHONE = '+509 4873 1450';
const CONTACT_EMAIL = 'panaceeeducation@gmail.com';

// The institution's full roster of formations (independent of which ones
// already have a week-by-week template registered) — feeds the closing
// "other formations" page. Kept out of "Rolling Door", same as the rest of
// the finance/programme modules.
const ALL_FORMATIONS = [
  'Installation de caméra de surveillance',
  'Électricité',
  'Sheetrock',
  'Windows',
];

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

// Small hand-drawn vector icons (no icon font needed/embeddable in jsPDF's
// core fonts) — a receiver-like pill shape and a simple envelope.
function drawPhoneIcon(pdf, cx, cy, s, color) {
  pdf.setFillColor(color);
  pdf.circle(cx, cy - s * 0.5, s * 0.34, 'F');
  pdf.circle(cx, cy + s * 0.5, s * 0.34, 'F');
  pdf.roundedRect(cx - s * 0.17, cy - s * 0.5, s * 0.34, s, s * 0.17, s * 0.17, 'F');
}

// The envelope body is always white-filled (so it reads on both a white page
// and a solid green card), so its flap lines are drawn in a fixed dark shade
// that stays visible against that white fill either way — not the `color`
// param, which is for the surrounding text/phone icon instead.
function drawEmailIcon(pdf, x, y, w, h) {
  pdf.setDrawColor(BRAND_GREEN);
  pdf.setLineWidth(0.6);
  pdf.setFillColor('#ffffff');
  pdf.roundedRect(x, y, w, h, 1, 1, 'FD');
  pdf.line(x, y, x + w / 2, y + h * 0.62);
  pdf.line(x + w, y, x + w / 2, y + h * 0.62);
}

export async function buildProgrammePdf({ formation, curso }) {
  const template = PROGRAM_TEMPLATES[formation];
  if (!template) throw new Error(`Aucun programme enregistré pour "${formation}"`);

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;
  // Sized for comfortable reading on a phone screen (this gets shared
  // digitally, not just printed) — more pages is fine, tiny text isn't.
  const bodyFontSize = 12.5;
  const lineH = 6.2;

  const logoDataUrl = await loadLogoDataUrl();
  let page = 1;

  // This document is meant to be printed, not just viewed on screen — most
  // home/office printers can't deposit ink all the way to the paper edge, so
  // nothing (the color band, text) touches the true edge; everything stays
  // a few mm in from every side.
  const drawChrome = () => {
    pdf.setFillColor(BRAND_GREEN);
    pdf.roundedRect(8, 8, pageW - 16, 6, 1.5, 1.5, 'F');
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor('#94a3b8');
    pdf.text('Panacée Éducation', marginX, pageH - 10);
  };

  const newPage = () => {
    pdf.addPage();
    page += 1;
    drawChrome();
    return 26;
  };

  // A stacked, legible contact block: icon + bigger text, phone above email,
  // centered as a unit — used on the cover and reused (in white) in the
  // closing call-to-action.
  const drawContactBlock = (centerX, startY, color, iconBg) => {
    let cy = startY;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13.5);
    const phoneW = pdf.getTextWidth(CONTACT_PHONE);
    const phoneIconX = centerX - phoneW / 2 - 9;
    drawPhoneIcon(pdf, phoneIconX, cy - 1.3, 5.2, iconBg);
    pdf.setTextColor(color);
    pdf.text(CONTACT_PHONE, centerX + 3, cy, { align: 'center' });
    cy += 9.5;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(12);
    const emailW = pdf.getTextWidth(CONTACT_EMAIL);
    const emailIconX = centerX - emailW / 2 - 11;
    drawEmailIcon(pdf, emailIconX - 3.2, cy - 3.2, 6.4, 4.6);
    pdf.setTextColor(color);
    pdf.text(CONTACT_EMAIL, centerX + 2, cy, { align: 'center' });
    return cy;
  };

  // --- Cover page ---
  drawChrome();
  let y = 28;
  if (logoDataUrl) {
    // The logo image already carries the "PANACÉE Éducation" wordmark below
    // its mark, so no separate title text is drawn here — just the slogan.
    // Its real aspect ratio (trimmed, transparent background) is ~186:218.
    const logoW = 40;
    const logoH = logoW * (218 / 186);
    pdf.addImage(logoDataUrl, 'PNG', (pageW - logoW) / 2, y, logoW, logoH);
    y += logoH + 5;
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(24);
    pdf.setTextColor(BRAND_DARK);
    pdf.text('PANACÉE ÉDUCATION', pageW / 2, y, { align: 'center' });
    y += 14;
  }
  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(13);
  pdf.setTextColor(BRAND_GREEN);
  pdf.text(SLOGAN, pageW / 2, y, { align: 'center' });
  y += 20;

  // Hero card: a soft-tinted rounded block holding the title, formation name
  // and quick facts — reads as one clean unit instead of loose floating text.
  const heroPadTop = 15;
  const heroPadBottom = 15;
  let heroH = heroPadTop + 12 + 15 + heroPadBottom;
  const details = curso ? [
    curso.duracao_semanas_padrao ? `${curso.duracao_semanas_padrao} semaines` : null,
    (curso.horas_sabado_padrao || curso.horas_domingo_padrao)
      // "3h" alone reads as a time of day (3 o'clock) rather than a
      // duration — spelling out "heures de cours" removes the ambiguity.
      ? `Samedi ${curso.horas_sabado_padrao || 0} heures de cours · Dimanche ${curso.horas_domingo_padrao || 0} heures de cours` : null,
  ].filter(Boolean).join('   —   ') : '';
  if (details) heroH += 9;

  pdf.setFillColor(BRAND_GREEN_SOFT);
  pdf.roundedRect(marginX, y, contentW, heroH, 4, 4, 'F');
  pdf.setDrawColor(BRAND_GREEN_LIGHT);
  pdf.setLineWidth(0.5);
  pdf.roundedRect(marginX, y, contentW, heroH, 4, 4, 'S');

  let hy = y + heroPadTop;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(MUTED);
  pdf.text('PROGRAMME DE FORMATION', pageW / 2, hy, { align: 'center', charSpace: 0.5 });
  hy += 13;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(26);
  pdf.setTextColor(BRAND_GREEN);
  pdf.text(formation, pageW / 2, hy, { align: 'center' });
  hy += 11;
  if (details) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(12.5);
    pdf.setTextColor('#475569');
    pdf.text(details, pageW / 2, hy, { align: 'center' });
  }
  y += heroH + 20;

  drawContactBlock(pageW / 2, y, BRAND_GREEN, BRAND_GREEN);

  // --- Content pages, grouped by week, each as a self-contained card ---
  y = newPage();
  const weeks = groupByWeek(template);

  weeks.forEach(([weekNum, entries]) => {
    // Measure first — a card's background has to be drawn before its text,
    // but its height depends on how many lines each entry wraps to.
    const measured = entries.map(entry => {
      const lines = pdf.setFont('helvetica', 'normal').setFontSize(bodyFontSize).splitTextToSize(entry.content, contentW - 14);
      return { entry, lines, h: (entry.day ? 9 : 0) + lines.length * lineH };
    });
    const headerH = 20;
    const padBottom = 9;
    const cardH = headerH + measured.reduce((s, m) => s + m.h + 6, 0) + padBottom;

    if (y + cardH > pageH - 18) y = newPage();

    pdf.setFillColor(CARD_BG);
    pdf.roundedRect(marginX, y, contentW, cardH, 3.5, 3.5, 'F');
    pdf.setFillColor(BRAND_GREEN);
    pdf.rect(marginX, y + 1.5, 2, cardH - 3, 'F');

    // Week number badge + title.
    const badgeCx = marginX + 16;
    const badgeCy = y + 15.5;
    pdf.setFillColor(BRAND_GREEN);
    pdf.circle(badgeCx, badgeCy, 7.8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12.5);
    pdf.setTextColor('#ffffff');
    pdf.text(String(weekNum || '•'), badgeCx, badgeCy + 1.5, { align: 'center' });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(BRAND_DARK);
    pdf.text(weekNum ? `Semaine ${weekNum}` : 'Programme', badgeCx + 13, badgeCy + 1.5);

    let iy = y + headerH + 5;
    measured.forEach(({ entry, lines }) => {
      if (entry.day) {
        const label = entry.day.toUpperCase();
        const labelW = pdf.setFont('helvetica', 'bold').setFontSize(9.5).getTextWidth(label) + 8;
        pdf.setFillColor(BRAND_GREEN_SOFT);
        pdf.roundedRect(marginX + 11, iy - 4.8, labelW, 7, 2.2, 2.2, 'F');
        pdf.setTextColor(BRAND_GREEN);
        pdf.text(label, marginX + 11 + labelW / 2, iy, { align: 'center' });
        iy += 9;
      }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(bodyFontSize);
      pdf.setTextColor(BRAND_DARK);
      pdf.text(lines, marginX + 11, iy);
      iy += lines.length * lineH + 6;
    });

    y += cardH + 8;
  });

  // --- Closing page: the institution's other formations ---
  y = newPage();
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(19);
  pdf.setTextColor(BRAND_DARK);
  const introLines = pdf.splitTextToSize('Panacée Éducation gen lòt Fòmasyon tankou:', contentW);
  pdf.text(introLines, marginX, y);
  y += introLines.length * 8.5 + 12;

  const others = ALL_FORMATIONS.filter(f => f !== formation);
  const rowH = 24;
  others.forEach(name => {
    if (y + rowH > pageH - 18) y = newPage();
    pdf.setFillColor(CARD_BG);
    pdf.roundedRect(marginX, y, contentW, rowH, 3.5, 3.5, 'F');
    pdf.setFillColor(BRAND_GREEN);
    pdf.circle(marginX + 14, y + rowH / 2, 8.5, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor('#ffffff');
    pdf.text(name.charAt(0).toUpperCase(), marginX + 14, y + rowH / 2 + 1.8, { align: 'center' });
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(BRAND_DARK);
    pdf.text(name, marginX + 29, y + rowH / 2 + 1.8);
    y += rowH + 7;
  });

  y += 10;
  const ctaH = 46;
  if (y + ctaH > pageH - 18) y = newPage();
  pdf.setFillColor(BRAND_GREEN);
  pdf.roundedRect(marginX, y, contentW, ctaH, 4, 4, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor('#ffffff');
  pdf.text('Pou plis enfòmasyon, kontakte nou', pageW / 2, y + 13, { align: 'center' });
  drawContactBlock(pageW / 2, y + 27, '#ffffff', '#ffffff');

  // Page numbers, now that the total is known.
  for (let i = 1; i <= page; i++) {
    pdf.setPage(i);
    pdf.setFontSize(9);
    pdf.setTextColor('#94a3b8');
    pdf.text(`${i} / ${page}`, pageW - marginX, pageH - 10, { align: 'right' });
  }

  return pdf;
}
