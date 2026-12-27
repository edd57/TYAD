import { sb } from '../supabase.js';
import { esc, toast, fmtDate, upload, busy, loadSettings, loadScript, normalizePhone, toDateInput } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { offerArchive } from './archive-save.js';

const GRADES = ['الأولى إعدادي', 'الثانية إعدادي', 'الثالثة إعدادي', 'الجذع المشترك', 'الأولى باكالوريا', 'الثانية باكالوريا'];
const opts = (list, sel) => list.map((v) => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
const field = (id, label, val = '', type = 'text') => `<div><label class="lbl">${label}</label><input id="${id}" type="${type}" class="inp" value="${esc(val ?? '')}"></div>`;
const act = (name, icon, title, color = 'bg-slate-100') => `<button data-${name} title="${title}" aria-label="${title}" class="px-2 py-1.5 rounded-lg ${color}"><i class="fa-solid ${icon}"></i></button>`;
const out = (l) => l.book_loan_items.reduce((s, i) => s + i.qty - i.returned_qty, 0);
const total = (l) => l.book_loan_items.reduce((s, i) => s + i.qty * i.fee, 0);
const today = () => toDateInput(new Date());
const late = (l) => out(l) > 0 && l.due_at < today();
const status = (l) => !out(l) ? 'تم الإرجاع' : late(l) ? 'متأخر' : 'معار';
const schoolYear = () => { const d = new Date(), y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${y + 1}`; };

const VIEWS = {
  loans: { label: 'الإعارات', add: 'تسجيل إعارة', head: ['الوصل', 'التلميذ', 'الكتب', 'أعيرت في', 'أجل الإرجاع', 'الحالة', ''] },
  books: { label: 'الكتب', add: 'إضافة كتاب', head: ['الغلاف', 'العنوان', 'المادة', 'المستوى', 'المتوفر', 'واجب الكراء', ''] },
  students: { label: 'التلاميذ', add: 'إضافة تلميذ', head: ['الاسم', 'رقم مسار', 'المستوى', 'المؤسسة', 'الهاتف', 'بحوزته', ''] },
  transport: { label: 'النقل المدرسي' },
};

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div class="flex gap-2 overflow-x-auto" id="nav"></div>
    <div id="soon" class="card text-center py-16 hidden"><i class="fa-solid fa-bus text-4xl text-tyadBlue"></i><h3 class="font-black text-tyadDark mt-3">النقل المدرسي</h3><p class="text-sm text-slate-500 font-bold mt-1">قريباً</p></div>
    <div id="main" class="space-y-4">
      <div class="grid grid-cols-3 gap-3" id="stats"></div>
      <div class="card flex flex-wrap justify-between gap-2"><div class="flex flex-wrap gap-2"><input id="s" class="inp !w-56" placeholder="بحث"><select id="f" class="inp !w-40"><option value="">كل الإعارات</option><option>معار</option><option>متأخر</option><option>تم الإرجاع</option></select></div>
        <div class="flex flex-wrap gap-2"><button id="xlsx" class="btn btn-xlsx">Excel</button><button id="pdf" class="btn btn-pdf">PDF</button><button id="add" class="btn btn-add"></button></div></div>
      <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600" id="head"></thead><tbody id="body" class="divide-y"></tbody></table></div></div></div>`;
  const q = (s) => el.querySelector(s);
  let view = 'loans', books = [], students = [], loans = [];

  const held = (sid) => loans.filter((l) => l.student_id === sid).reduce((s, l) => s + out(l), 0);
  const titles = (l) => l.book_loan_items.map((i) => `${i.books.title}${i.qty > 1 ? ' ×' + i.qty : ''}`).join('، ');
  function filtered() {
    const t = q('#s').value.trim().toLowerCase(), has = (...a) => !t || a.join(' ').toLowerCase().includes(t);
    if (view === 'books') return books.filter((b) => has(b.title, b.subject, b.grade));
    if (view === 'students') return students.filter((s) => has(s.full_name, s.massar_id, s.school, s.grade));
    return loans.filter((l) => (!q('#f').value || status(l) === q('#f').value) && has(l.students.full_name, l.students.massar_id, titles(l), l.receipt_no));
  }
  const td = (cells, id) => `<tr data-id="${id}">${cells.map((c) => `<td class="p-3">${c}</td>`).join('')}</tr>`;
  const row = {
    loans: (l) => td([l.receipt_no, `<b>${esc(l.students.full_name)}</b><div class="text-xs text-slate-500">${esc(l.students.massar_id || '')}</div>`, esc(titles(l)), fmtDate(l.loaned_at), fmtDate(l.due_at),
      `<b class="${late(l) ? 'text-red-600' : out(l) ? 'text-tyadOrange' : 'text-green-600'}">${status(l)}${out(l) ? ` (${out(l)})` : ''}</b>${total(l) && !l.paid ? '<div class="text-xs text-red-600">الواجب غير مؤدى</div>' : ''}`,
      `${act('return', 'fa-rotate-left', 'تسجيل الإرجاع')} ${act('receipt', 'fa-file-pdf', 'وصل الاستلام', 'bg-red-50 text-red-600')} ${act('del', 'fa-trash', 'حذف', 'bg-red-50 text-red-600')}`], l.id),
    books: (b) => td([b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" class="w-10 h-14 object-cover rounded">` : '—', esc(b.title), esc(b.subject), esc(b.grade), `<b>${b.available}</b> / ${b.copies}`, b.fee ? b.fee + ' د.م' : 'مجاناً',
      `${act('edit', 'fa-pen', 'تعديل')} ${act('del', 'fa-trash', 'حذف', 'bg-red-50 text-red-600')}`], b.id),
    students: (s) => td([esc(s.full_name), esc(s.massar_id || '—'), esc(s.grade), esc(s.school || '—'), esc(s.phone || '—'), held(s.id), `${act('edit', 'fa-pen', 'تعديل')} ${act('del', 'fa-trash', 'حذف', 'bg-red-50 text-red-600')}`], s.id),
  };

  function render() {
    q('#nav').innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button data-v="${k}" class="btn ${k === view ? 'btn-add' : 'bg-white border'}">${v.label}${k === 'transport' ? ' (قريباً)' : ''}</button>`).join('');
    const soon = view === 'transport'; q('#soon').classList.toggle('hidden', !soon); q('#main').classList.toggle('hidden', soon);
    if (soon) return;
    q('#f').classList.toggle('hidden', view !== 'loans');
    q('#add').innerHTML = `<i class="fa-solid fa-plus"></i> ${VIEWS[view].add}`;
    q('#stats').innerHTML = [['نسخ معارة', loans.reduce((s, l) => s + out(l), 0)], ['نسخ متوفرة', books.reduce((s, b) => s + b.available, 0)], ['إعارات متأخرة', loans.filter(late).length]]
      .map(([k, v]) => `<div class="card !p-4"><p class="text-xs text-slate-500 font-bold">${k}</p><p class="text-2xl font-black text-tyadDark">${v}</p></div>`).join('');
    q('#head').innerHTML = `<tr>${VIEWS[view].head.map((h) => `<th class="p-3">${h}</th>`).join('')}</tr>`;
    q('#body').innerHTML = filtered().map(row[view]).join('') || '<tr><td colspan="7" class="p-10 text-center text-slate-400 font-bold">لا توجد بيانات بعد</td></tr>';
  }

  // Supabase returns at most 1000 rows per request, so read in pages
  async function all(table, sel, order) {
    let rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select(sel).order(order).order('id').range(from, from + 999);
      if (error) throw error;
      rows = rows.concat(data); if (data.length < 1000) return rows;
    }
  }
  async function show() {
    [books, students, loans] = await Promise.all([all('book_stock', '*', 'title'), all('students', '*', 'full_name'),
      all('book_loans', '*, students(*), book_loan_items(*, books(title, subject))', 'receipt_no')]);
    loans.reverse(); render();
  }

  async function save(btn, close, job) {
    busy(btn, true, 'جارٍ الحفظ...');
    try { const { error } = await job(); if (error) throw error; close(); toast('تم الحفظ'); await show(); }
    catch (e) { toast(e.code === '23505' ? 'رقم مسار مسجل من قبل' : e.message, 'err'); busy(btn, false); }
  }
  const form = (title, body) => { const m = modal(`<h3 class="font-black text-tyadDark mb-3">${title}</h3><div class="space-y-3">${body}<button id="save" class="btn btn-add w-full">حفظ</button></div>`); return { ...m, $: (s) => m.el.querySelector(s) }; };
  const write = (table, id, data) => (id ? sb.from(table).update(data).eq('id', id) : sb.from(table).insert(data));

  function bookForm(id) {
    const b = books.find((x) => x.id === id) || { copies: 1, fee: 0 };
    const { $, close } = form(id ? 'تعديل كتاب' : 'إضافة كتاب', field('title', 'العنوان *', b.title) + field('subject', 'المادة *', b.subject)
      + `<div><label class="lbl">المستوى</label><select id="grade" class="inp">${opts(GRADES, b.grade)}</select></div>` + field('copies', 'عدد النسخ', b.copies, 'number') + field('fee', 'واجب الكراء (درهم، 0 = مجاناً)', b.fee, 'number')
      + '<div><label class="lbl">صورة الغلاف</label><input id="cover" type="file" accept="image/*" class="text-xs w-full"></div>');
    $('#save').onclick = () => {
      const d = { title: $('#title').value.trim(), subject: $('#subject').value.trim(), grade: $('#grade').value, copies: Number($('#copies').value), fee: Number($('#fee').value) };
      if (!d.title || !d.subject) return toast('أدخل العنوان والمادة', 'err');
      save($('#save'), close, async () => { const f = $('#cover').files[0]; if (f) d.cover_url = await upload(f, 'books'); return write('books', id, d); });
    };
  }

  function studentForm(id) {
    const s = students.find((x) => x.id === id) || {};
    const F = [['full_name', 'الاسم الكامل *'], ['massar_id', 'رقم مسار (اختياري)'], ['birth_date', 'تاريخ الازدياد', 'date'], ['school', 'المؤسسة'], ['phone', 'الهاتف', 'tel'], ['email', 'البريد الإلكتروني', 'email'], ['address', 'العنوان'], ['pickup_point', 'نقطة الركوب']];
    const { $, close } = form(id ? 'تعديل تلميذ' : 'إضافة تلميذ', F.map(([k, l, t]) => field(k, l, s[k], t)).join('') + `<div><label class="lbl">المستوى</label><select id="grade" class="inp">${opts(GRADES, s.grade)}</select></div>`);
    $('#save').onclick = () => {
      const d = Object.fromEntries(F.map(([k]) => [k, $('#' + k).value.trim() || null]));
      d.grade = $('#grade').value; d.massar_id = d.massar_id?.toUpperCase() || null; d.phone = d.phone && normalizePhone(d.phone);
      if (!d.full_name) return toast('أدخل الاسم الكامل', 'err');
      save($('#save'), close, () => write('students', id, d));
    };
  }

  function loanForm() {
    if (!students.length || !books.some((b) => b.available > 0)) return toast('أضف تلميذاً وكتاباً متوفراً أولاً', 'err');
    const y = schoolYear();
    const labels = new Map();
    students.forEach((s) => {
      const base = [s.full_name, s.massar_id || s.grade].join(' — ');
      let label = base;
      for (let n = 2; labels.has(label); n++) label = `${base} (${n}${s.phone ? '، ' + s.phone : ''})`;
      labels.set(label, s);
    });
    const { $, el: m, close } = form('تسجيل إعارة', `<div><label class="lbl">التلميذ *</label><input id="who" list="stu" class="inp" placeholder="اكتب الاسم أو رقم مسار"><datalist id="stu">${[...labels.keys()].map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist><p id="info" class="text-xs font-bold mt-1"></p></div>
      <label class="text-xs font-bold flex gap-2"><input type="checkbox" id="allG"> عرض كتب كل المستويات</label><div id="list" class="max-h-52 overflow-y-auto border rounded-xl divide-y"></div>`
      + field('loaned', 'تاريخ الإعارة', today(), 'date') + field('due', 'أجل الإرجاع', `${y.slice(5)}-06-30`, 'date') + field('note', 'ملاحظة') + '<label class="text-xs font-bold flex gap-2"><input type="checkbox" id="paid"> تم أداء واجب الكراء</label>');
    const picked = {}, student = () => { const v = $('#who').value.trim(); return labels.get(v) || students.find((s) => s.massar_id && s.massar_id === v.toUpperCase()); };
    const list = () => {
      const s = student();
      $('#info').textContent = s ? `${s.full_name} · ${s.grade} · بحوزته ${held(s.id)} كتاب` : '';
      $('#list').innerHTML = books.filter((b) => b.available > 0 && (!s || $('#allG').checked || b.grade === s.grade))
        .map((b) => `<label class="flex justify-between items-center gap-2 p-2 text-xs font-bold"><span>${esc(b.title)} (${esc(b.subject)}) · متوفر ${b.available}</span><input type="number" min="0" max="${b.available}" value="${picked[b.id] || 0}" data-b="${b.id}" class="inp !w-20"></label>`).join('') || '<p class="p-3 text-xs">لا توجد كتب متوفرة لهذا المستوى</p>';
    };
    $('#who').oninput = () => { Object.keys(picked).forEach((k) => delete picked[k]); list(); }; $('#allG').onchange = list;
    m.addEventListener('input', (e) => { if (e.target.dataset.b) picked[e.target.dataset.b] = Number(e.target.value); });
    list();
    $('#save').onclick = () => {
      const s = student(), items = Object.entries(picked).filter(([, n]) => n > 0).map(([book_id, qty]) => ({ book_id, qty }));
      if (!s) return toast('اختر تلميذاً مسجلاً', 'err');
      if (!items.length) return toast('اختر كتاباً واحداً على الأقل', 'err');
      if (!$('#due').value || $('#due').value < $('#loaned').value) return toast('راجع أجل الإرجاع', 'err');
      let newId;
      save($('#save'), close, async () => {
        const r = await sb.rpc('create_book_loan', { p_student: s.id, p_year: y, p_loaned: $('#loaned').value, p_due: $('#due').value, p_paid: $('#paid').checked, p_note: $('#note').value.trim() || null, p_items: items });
        newId = r.data; return r;
      }).then(() => { const l = loans.find((x) => x.id === newId); if (l) receipt(l).catch((e) => toast(e.message, 'err')); });
    };
  }

  function returnForm(l) {
    const { $, close } = form(`إرجاع الكتب — ${esc(l.students.full_name)}`, l.book_loan_items.map((i, n) => field('r' + n, `${esc(i.books.title)} · المُرجع من أصل ${i.qty}`, i.returned_qty, 'number')).join('')
      + field('when', 'تاريخ الإرجاع', today(), 'date') + `<label class="text-xs font-bold flex gap-2"><input type="checkbox" id="paid" ${l.paid ? 'checked' : ''}> تم أداء واجب الكراء</label>`);
    $('#save').onclick = () => save($('#save'), close, async () => {
      for (const [n, i] of l.book_loan_items.entries()) {
        const v = Number($('#r' + n).value); if (v === i.returned_qty) continue;
        const r = await sb.from('book_loan_items').update({ returned_qty: v, returned_at: v ? $('#when').value : null }).eq('id', i.id); if (r.error) return r;
      }
      return sb.from('book_loans').update({ paid: $('#paid').checked }).eq('id', l.id);
    });
  }

  // Rendered as HTML then captured, so Arabic shapes correctly (same approach as export.js)
  async function receipt(l) {
    const s = await loadSettings(), st = l.students;
    await Promise.all([loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'), loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js')]);
    await document.fonts.ready;
    const c = 'border:1px solid #cbd5e1;padding:8px;text-align:right;white-space:normal;text-wrap:wrap;overflow-wrap:break-word;';
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;min-height:1123px;padding:48px;background:#fff;color:#1E293B;direction:rtl;font:14px/1.8 Cairo,sans-serif';
    host.innerHTML = `<div style="display:flex;justify-content:space-between;border-bottom:3px solid #1D63B8;padding-bottom:12px"><div><div style="font-size:20px;font-weight:900;color:#123D73">${esc(s.name)}</div><div>برنامج «عندي كتابك»</div></div>${s.logo ? `<img src="${esc(s.logo)}" crossorigin="anonymous" style="height:72px">` : ''}</div>
      <h2 style="font-size:18px;font-weight:900;margin:18px 0 8px">وصل استلام كتب رقم ${l.receipt_no} — الموسم ${esc(l.school_year)}</h2>
      <p>التلميذ(ة): <b>${esc(st.full_name)}</b>${st.massar_id ? '<br>رقم مسار: ' + esc(st.massar_id) : ''}<br>المستوى: ${esc(st.grade)} ${st.school ? '— ' + esc(st.school) : ''}<br>تاريخ الاستلام: ${fmtDate(l.loaned_at)}<br>آخر أجل للإرجاع: <b>${fmtDate(l.due_at)}</b></p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0"><tr>${['الكتاب', 'المادة', 'العدد', 'الواجب'].map((h) => `<th style="${c};background:#E8F0FB">${h}</th>`).join('')}</tr>
      ${l.book_loan_items.map((i) => `<tr>${[esc(i.books.title), esc(i.books.subject), i.qty, i.qty * i.fee + ' د.م'].map((v) => `<td style="${c}">${v}</td>`).join('')}</tr>`).join('')}</table>
      <p><b>المجموع: ${total(l)} د.م</b> ${total(l) ? (l.paid ? '(مؤدى)' : '(غير مؤدى)') : '(مجاناً)'}</p>
      <p>ألتزم بالمحافظة على الكتب وإرجاعها داخل الأجل المحدد.</p>
      <div style="display:flex;justify-content:space-between;margin-top:48px;font-weight:800"><span>توقيع التلميذ(ة)</span><span>توقيع ولي الأمر</span><span>توقيع وختم الجمعية</span></div>`;
    document.body.append(host);
    try {
      const cv = await window.html2canvas(host, { scale: 2, useCORS: true, backgroundColor: '#fff' });
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      const k = Math.min(210 / cv.width, 297 / cv.height);   // long lists shrink to fit one page
      pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', (210 - cv.width * k) / 2, 0, cv.width * k, cv.height * k);
      pdf.save(`receipt-${l.receipt_no}${st.massar_id ? '-' + st.massar_id : ''}.pdf`);
      offerArchive(pdf.output('blob'), { category: 'programs', title: `وصل استلام كتب رقم ${l.receipt_no} — ${st.full_name}`, sourceKey: 'loan:' + l.id, date: l.loaned_at });
    } finally { host.remove(); }
  }

  const COLS = {
    loans: [['الوصل', (l) => l.receipt_no], ['التلميذ', (l) => l.students.full_name], ['رقم مسار', (l) => l.students.massar_id], ['الهاتف', (l) => l.students.phone || ''], ['الكتب', titles], ['أعيرت في', (l) => l.loaned_at], ['أجل الإرجاع', (l) => l.due_at], ['الحالة', status], ['غير مُرجعة', out]],
    books: [['العنوان', (b) => b.title], ['المادة', (b) => b.subject], ['المستوى', (b) => b.grade], ['النسخ', (b) => b.copies], ['المتوفر', (b) => b.available], ['الواجب', (b) => b.fee]],
    students: [['الاسم', (s) => s.full_name], ['رقم مسار', (s) => s.massar_id], ['المستوى', (s) => s.grade], ['المؤسسة', (s) => s.school || ''], ['الهاتف', (s) => s.phone || ''], ['نقطة الركوب', (s) => s.pickup_point || '']],
  };
  const exporter = (fn) => () => fn({ category: 'programs', title: VIEWS[view].label, sheet: VIEWS[view].label, filename: view + '-' + today(), rows: filtered(), columns: COLS[view].map(([h, v]) => ({ h, v })) }).catch((e) => toast(e.message, 'err'));
  q('#xlsx').onclick = exporter(exportXlsx); q('#pdf').onclick = exporter(exportPdf);
  q('#s').oninput = render; q('#f').onchange = render;
  q('#nav').onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { view = v; q('#s').value = ''; render(); } };
  q('#add').onclick = () => ({ loans: loanForm, books: bookForm, students: studentForm })[view]();
  q('#body').onclick = async (e) => {
    const id = e.target.closest('tr')?.dataset.id, b = e.target.closest('button'); if (!id || !b) return;
    if ('edit' in b.dataset) return view === 'books' ? bookForm(id) : studentForm(id);
    const l = loans.find((x) => x.id === id);
    if ('return' in b.dataset) return returnForm(l);
    if ('receipt' in b.dataset) return receipt(l).catch((err) => toast(err.message, 'err'));
    if (!confirm(view === 'loans' ? 'حذف هذه الإعارة نهائياً؟ (للإرجاع استعمل زر الإرجاع)' : 'تأكيد الحذف؟')) return;
    const { error } = await sb.from({ loans: 'book_loans', books: 'books', students: 'students' }[view]).delete().eq('id', id);
    if (error) toast(error.code === '23503' ? 'لا يمكن الحذف: له إعارات مسجلة' : error.message, 'err'); else await show();
  };
  return { show };
}
