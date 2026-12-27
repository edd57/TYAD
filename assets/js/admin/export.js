// Shared Excel (.xlsx) and PDF export for any table.
// columns: [{ h: 'header', v: (row) => value, pdf: false /* omit from PDF */ }]
import { loadScript, loadSettings, esc } from '../ui.js';
import { offerArchive } from './archive-save.js';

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
export async function exportPdf({ title, filename, columns, rows, footer, category, archiveTitle }) {
  const s = await loadSettings();
  await Promise.all([loadScript(JSPDF), loadScript(H2C)]);

  const cols = columns.filter((c) => c.pdf !== false);
  const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const today = new Date().toLocaleDateString('ar-MA');

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await document.fonts.ready;

  const footerHtml = footer
    ? `<div data-pdf-footer style="margin-top:14px;padding:10px 14px;background:#E8F0FB;border-right:5px solid #1D63B8;font-weight:800;font-size:14px;color:#123D73;line-height:1.6">${esc(footer)}</div>`
    : '';

  const buildPageShell = (pageNum) => {
    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;left:-10000px;top:0;width:1123px;height:794px;overflow:hidden;background:#fff;direction:rtl;font-family:Cairo,sans-serif;box-sizing:border-box;padding:28px 36px;color:#1E293B';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1D63B8;padding-bottom:10px;margin-bottom:14px">
        <div>
          <div style="font-size:20px;font-weight:900;color:#123D73;line-height:1.5">${esc(s.name)}</div>
          <div style="font-size:16px;font-weight:800;color:#1D63B8;line-height:1.5">${esc(title)}</div>
        </div>
        <div data-page-label style="font-size:12px;color:#64748b;text-align:left;line-height:1.7">${today}<br>صفحة ${pageNum}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead>
          <tr>${cols.map((c) => `<th style="background:#123D73;color:#fff;padding:7px 8px;text-align:right;font-weight:700;line-height:1.5">${esc(c.h)}</th>`).join('')}</tr>
        </thead>
        <tbody></tbody>
      </table>`;
    return host;
  };

  const makeRowEl = (r, rowIndexOnPage) => {
    const tr = document.createElement('tr');
    tr.style.background = rowIndexOnPage % 2 ? '#F1F5F9' : '#fff';
    tr.innerHTML = cols
      .map(
        (c) =>
          `<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top;line-height:1.6;white-space:pre-line;text-wrap:wrap;overflow-wrap:break-word">${esc(c.v(r) ?? '')}</td>`
      )
      .join('');
    return tr;
  };

  const pageChunks = [[]];
  let host = buildPageShell(1);
  document.body.append(host);
  let tbody = host.querySelector('tbody');

  try {
    for (const row of rows) {
      const currentChunk = pageChunks[pageChunks.length - 1];
      const tr = makeRowEl(row, currentChunk.length);
      tbody.append(tr);

      if (host.scrollHeight > host.clientHeight && currentChunk.length > 0) {
        tr.remove();
        pageChunks.push([row]);

        host.remove();
        host = buildPageShell(pageChunks.length);
        document.body.append(host);
        tbody = host.querySelector('tbody');
        tbody.append(makeRowEl(row, 0));
      } else {
        currentChunk.push(row);
      }
    }

    if (footerHtml && pageChunks[pageChunks.length - 1].length > 1) {
      const footerEl = document.createElement('div');
      footerEl.innerHTML = footerHtml;
      const footerNode = footerEl.firstElementChild;
      host.append(footerNode);

      if (host.scrollHeight > host.clientHeight) {
        footerNode.remove();
        const lastChunk = pageChunks[pageChunks.length - 1];
        const spilloverRow = lastChunk.pop();
        if (tbody.lastElementChild) tbody.lastElementChild.remove();

        pageChunks.push([spilloverRow]);
        host.remove();
        host = buildPageShell(pageChunks.length);
        document.body.append(host);
        tbody = host.querySelector('tbody');
        tbody.append(makeRowEl(spilloverRow, 0));
      }
    }
  } finally {
    host.remove();
  }

  const totalPages = pageChunks.length;

  for (let p = 0; p < totalPages; p++) {
    const chunk = pageChunks[p];
    const isLast = p === totalPages - 1;
    const pageHost = buildPageShell(p + 1);
    pageHost.querySelector('[data-page-label]').innerHTML = `${today}<br>صفحة ${p + 1} / ${totalPages}`;

    const pageTbody = pageHost.querySelector('tbody');
    chunk.forEach((r, idx) => pageTbody.append(makeRowEl(r, idx)));

    if (isLast && footerHtml) {
      pageHost.insertAdjacentHTML('beforeend', footerHtml);
    }

    document.body.append(pageHost);
    try {
      const canvas = await window.html2canvas(pageHost, { scale: 2, backgroundColor: '#ffffff', logging: false });
      if (p) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
    } finally {
      pageHost.remove();
    }
  }

  pdf.save(filename + '.pdf');
  if (category) offerArchive(pdf.output('blob'), { category, title: archiveTitle || title, sourceKey: `export:${filename}:${new Date().toLocaleDateString('sv-SE')}` });
}
