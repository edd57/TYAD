// Shared Excel (.xlsx) and PDF export for any table.
// columns: [{ h: 'header', v: (row) => value, pdf: false /* omit from PDF */ }]
import { loadScript, loadSettings, esc } from '../ui.js';

const XLSX = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';

export async function exportXlsx({ sheet, filename, columns, rows, footer }) {
  await loadScript(XLSX); const X = window.XLSX;
  const body = rows.map((r) => columns.map((c) => c.v(r) ?? ''));
  const aoa = [columns.map((c) => c.h), ...body]; if (footer) aoa.push([], [footer]);
  const ws = X.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((c, i) => ({ wch: Math.min(45, Math.max(c.h.length, ...body.map((b) => String(b[i]).length)) + 2) }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, sheet.slice(0, 31)); X.writeFile(wb, filename + '.xlsx');
}

// PDF is built from rendered HTML pages (so Arabic shapes and joins correctly), A4 landscape.
export async function exportPdf({ title, filename, columns, rows, footer, perPage = 12 }) {
  const s = await loadSettings(); await Promise.all([loadScript(JSPDF), loadScript(H2C)]);
  const cols = columns.filter((c) => c.pdf !== false), pages = Math.max(1, Math.ceil(rows.length / perPage));
  const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const today = new Date().toLocaleDateString('ar-MA');
  for (let p = 0; p < pages; p++) {
    const chunk = rows.slice(p * perPage, (p + 1) * perPage), last = p === pages - 1;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1123px;height:794px;background:#fff;direction:rtl;font-family:Cairo,sans-serif;box-sizing:border-box;padding:28px 36px;color:#1E293B';
    host.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1D63B8;padding-bottom:10px;margin-bottom:14px">
        <div><div style="font-size:20px;font-weight:900;color:#123D73;line-height:1.5">${esc(s.name)}</div><div style="font-size:16px;font-weight:800;color:#1D63B8;line-height:1.5">${esc(title)}</div></div>
        <div style="font-size:12px;color:#64748b;text-align:left;line-height:1.7">${today}<br>صفحة ${p + 1} / ${pages}</div></div>
      <table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr>${cols.map((c) => `<th style="background:#123D73;color:#fff;padding:7px 8px;text-align:right;font-weight:700;line-height:1.5">${esc(c.h)}</th>`).join('')}</tr></thead>
        <tbody>${chunk.map((r, i) => `<tr style="background:${i % 2 ? '#F1F5F9' : '#fff'}">${cols.map((c) => `<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top;line-height:1.6;word-break:break-word">${esc(c.v(r) ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${last && footer ? `<div style="margin-top:14px;padding:10px 14px;background:#E8F0FB;border-right:5px solid #1D63B8;font-weight:800;font-size:14px;color:#123D73;line-height:1.6">${esc(footer)}</div>` : ''}`;
    document.body.append(host);
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); await document.fonts.ready;
      const canvas = await window.html2canvas(host, { scale: 2, backgroundColor: '#ffffff', logging: false });
      if (p) pdf.addPage(); pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
    } finally { host.remove(); }
  }
  pdf.save(filename + '.pdf');
}
