import { sb } from '../supabase.js';
import { esc, toast, fmtDate, upload, busy, loadSettings, loadScript, normalizePhone, toDateInput } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { offerArchive } from './archive-save.js';
import { icon, badge, actBtn, toolBtn, pageHeader, statCards, toolbar, renderDataList, loadingState, errorState, emptyState } from './ds.js';

const GRADES = ['الأولى إعدادي', 'الثانية إعدادي', 'الثالثة إعدادي', 'الجذع المشترك', 'الأولى باكالوريا', 'الثانية باكالوريا'];
const opts = (list, sel) => list.map((v) => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
const field = (id, label, val = '', type = 'text') => `<div><label class="lbl">${label}</label><input id="${id}" type="${type}" class="inp" value="${esc(val ?? '')}"></div>`;
const out = (l) => l.book_loan_items.reduce((s, i) => s + i.qty - i.returned_qty, 0);
const total = (l) => l.book_loan_items.reduce((s, i) => s + i.qty * i.fee, 0);
const today = () => toDateInput(new Date());
const late = (l) => out(l) > 0 && l.due_at < today();
const status = (l) => !out(l) ? 'تم الإرجاع' : late(l) ? 'متأخر' : 'معار';
const statusBadge = (l) => !out(l) ? badge('تم الإرجاع', 'green') : late(l) ? badge(`متأخر (${out(l)})`, 'red') : badge(`معار (${out(l)})`, 'orange');
const schoolYear = () => { const d = new Date(), y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${y + 1}`; };

const VIEWS = {
  loans: { label: 'الإعارات', add: 'تسجيل إعارة', icon: 'book-open' },
  books: { label: 'الكتب', add: 'إضافة كتاب', icon: 'book-open' },
  students: { label: 'التلاميذ', add: 'إضافة تلميذ', icon: 'users' },
  transport: { label: 'النقل المدرسي', icon: 'bus' },
};

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="flex flex-wrap gap-2" id="nav"></div>
    <div id="soon" class="hidden">${emptyState({ iconName: 'bus', title: 'النقل المدرسي', hint: 'قريباً' })}</div>
    <div id="main" class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3" id="stats"></div>
      ${toolbar({
        searchId: 's',
        searchPlaceholder: 'بحث...',
        filtersHtml: `<select id="f" class="inp lg:!w-auto"><option value="">كل الإعارات</option><option>معار</option><option>متأخر</option><option>تم الإرجاع</option></select>`,
        actionsHtml: `
          ${toolBtn('xlsx', { id: 'xlsx' })}
          ${toolBtn('pdf', { id: 'pdf' })}
          ${toolBtn('add', { id: 'add', label: 'تسجيل إعارة' })}
        `,
      })}
      <div id="listHost">${loadingState('جارٍ تحميل البرامج...')}</div>
    </div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let view = 'loans', books = [], students = [], loans = [], loaded = false, sort = { key: '', dir: 'asc' };

  const held = (sid) => loans.filter((l) => l.student_id === sid).reduce((s, l) => s + out(l), 0);
  const titles = (l) => l.book_loan_items.map((i) => `${i.books.title}${i.qty > 1 ? ' ×' + i.qty : ''}`).join('، ');

  const enrolled = () => students.filter((s) => s.person_id && s.active);

  function filtered() {
    const t = q('#s').value.trim().toLowerCase(), has = (...a) => !t || a.join(' ').toLowerCase().includes(t);
    let list;
    if (view === 'books') list = books.filter((b) => has(b.title, b.subject, b.grade));
    else if (view === 'students') list = enrolled().filter((s) => has(s.full_name, s.massar_id, s.school, s.grade));
    else list = loans.filter((l) => (!q('#f').value || status(l) === q('#f').value) && has(l.students.full_name, l.students.massar_id, titles(l), l.receipt_no));

    if (!sort.key) return list;
    const dir = sort.dir === 'asc' ? 1 : -1;
    const val = (x) => {
      if (sort.key === 'student_name') return x.students?.full_name || '';
      if (sort.key === 'held') return held(x.id);
      return x[sort.key] ?? '';
    };
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return (String(va) < String(vb) ? -1 : String(va) > String(vb) ? 1 : 0) * dir;
    });
  }

  const COLUMNS = {
    loans: [
      { key: 'receipt_no', label: 'الوصل', sortKey: 'receipt_no', nowrap: true, render: (l) => `<span class="font-mono font-bold text-slate-600">#${l.receipt_no}</span>` },
      { key: 'student', label: 'التلميذ', sortKey: 'student_name', hideOnCard: true, render: (l) => `<div><b class="text-tyadDark">${esc(l.students.full_name)}</b><div class="text-xs text-slate-500 font-mono">${esc(l.students.massar_id || '')}</div></div>` },
      { key: 'books', label: 'الكتب', cardFull: true, render: (l) => `<span class="text-xs text-slate-700">${esc(titles(l))}</span>` },
      { key: 'loaned_at', label: 'أعيرت في', sortKey: 'loaned_at', nowrap: true, render: (l) => `<span class="text-xs text-slate-500">${fmtDate(l.loaned_at)}</span>` },
      { key: 'due_at', label: 'أجل الإرجاع', sortKey: 'due_at', nowrap: true, render: (l) => `<span class="text-xs ${late(l) ? 'text-red-600 font-bold' : 'text-slate-600'}">${fmtDate(l.due_at)}</span>` },
      { key: 'status', label: 'الحالة', nowrap: true, hideOnCard: true, render: (l) => `${statusBadge(l)}${total(l) && !l.paid ? `<div class="mt-1">${badge('الواجب غير مؤدى', 'red')}</div>` : ''}` },
    ],
    books: [
      { key: 'cover', label: 'الغلاف', hideOnCard: true, render: (b) => b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" class="w-9 h-12 object-cover rounded-lg border">` : '<span class="text-slate-300">—</span>' },
      { key: 'title', label: 'العنوان', sortKey: 'title', hideOnCard: true, render: (b) => `<b class="text-tyadDark">${esc(b.title)}</b>` },
      { key: 'subject', label: 'المادة', sortKey: 'subject', nowrap: true, render: (b) => esc(b.subject) },
      { key: 'grade', label: 'المستوى', sortKey: 'grade', nowrap: true, render: (b) => badge(b.grade, 'blue') },
      { key: 'available', label: 'المتوفر', sortKey: 'available', nowrap: true, render: (b) => `<b>${b.available}</b> / ${b.copies}` },
      { key: 'fee', label: 'واجب الكراء', sortKey: 'fee', nowrap: true, render: (b) => b.fee ? `<b class="text-tyadGreen">${b.fee} د.م</b>` : badge('مجاناً', 'slate') },
    ],
    students: [
      { key: 'full_name', label: 'الاسم', sortKey: 'full_name', hideOnCard: true, render: (s) => `<b class="text-tyadDark">${esc(s.full_name)}</b>` },
      { key: 'massar_id', label: 'رقم مسار', sortKey: 'massar_id', nowrap: true, render: (s) => s.massar_id ? `<span class="font-mono text-xs" dir="ltr">${esc(s.massar_id)}</span>` : '—' },
      { key: 'grade', label: 'المستوى', sortKey: 'grade', nowrap: true, render: (s) => badge(s.grade, 'blue') },
      { key: 'school', label: 'المؤسسة', sortKey: 'school', render: (s) => esc(s.school || '—') },
      { key: 'phone', label: 'الهاتف', nowrap: true, render: (s) => s.phone ? `<span class="font-mono text-xs" dir="ltr">${esc(s.phone)}</span>` : '—' },
      { key: 'held', label: 'بحوزته', sortKey: 'held', nowrap: true, render: (s) => { const h = held(s.id); return h ? badge(`${h} كتاب`, 'orange') : '<span class="text-slate-300">0</span>'; } },
    ],
  };

  const renderActions = (item, mode) => {
    const ic = mode === 'card' ? false : true;
    if (view === 'loans') {
      return `<div class="inline-flex flex-wrap items-center gap-1 w-full lg:w-auto flex-nowrap">
        ${actBtn('return', { attrs: 'data-return', title: 'تسجيل الإرجاع', iconOnly: ic })}
        ${actBtn('pdf', { attrs: 'data-receipt', title: 'وصل الاستلام (PDF)', iconOnly: false })}
        ${actBtn('delete', { attrs: 'data-del' })}
      </div>`;
    }
    return `<div class="inline-flex items-center gap-1">
      ${actBtn('edit', { attrs: 'data-edit', iconOnly: ic })}
      ${view === 'books' ? actBtn('delete', { attrs: 'data-del' }) : ''}
    </div>`;
  };

  const cardHeaderFor = (item) => {
    if (view === 'loans') {
      return {
        title: esc(item.students.full_name),
        subtitle: `وصل #${item.receipt_no}${item.students.massar_id ? ` • ${esc(item.students.massar_id)}` : ''}`,
        badge: statusBadge(item),
      };
    }
    if (view === 'books') {
      return {
        avatar: item.cover_url ? `<img src="${esc(item.cover_url)}" alt="" class="w-10 h-14 object-cover rounded-lg border shrink-0">` : '',
        title: esc(item.title),
        subtitle: esc(item.subject),
        badge: badge(`${item.available}/${item.copies}`, item.available > 0 ? 'green' : 'red'),
      };
    }
    return {
      title: esc(item.full_name),
      subtitle: item.massar_id ? `<span class="font-mono" dir="ltr">${esc(item.massar_id)}</span>` : esc(item.school || ''),
      badge: badge(item.grade, 'blue'),
    };
  };

  function render() {
    q('#headHost').innerHTML = pageHeader({
      iconName: 'book-open',
      title: 'البرامج',
      subtitle: 'برنامج «عندي كتابك» لإعارة الكتب المدرسية والنقل المدرسي',
    });

    q('#nav').innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-v="${k}" class="btn ${k === view ? 'btn-add' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}">${icon(v.icon, 'w-4 h-4')}<span>${v.label}${k === 'transport' ? ' (قريباً)' : ''}</span></button>`).join('');
    const soon = view === 'transport'; q('#soon').classList.toggle('hidden', !soon); q('#main').classList.toggle('hidden', soon);
    if (soon) return;
    q('#f').classList.toggle('hidden', view !== 'loans');
    q('#add').classList.toggle('hidden', view === 'students');
    q('#add').querySelector('span').textContent = VIEWS[view].add;

    q('#stats').innerHTML = statCards([
      { label: 'نسخ معارة', value: loans.reduce((s, l) => s + out(l), 0), icon: 'book-open', tone: 'blue' },
      { label: 'نسخ متوفرة', value: books.reduce((s, b) => s + b.available, 0), icon: 'circle-check', tone: 'green' },
      { label: 'إعارات متأخرة', value: loans.filter(late).length, icon: 'hourglass', tone: 'red' },
    ]);

    renderDataList(q('#listHost'), {
      items: filtered(),
      columns: COLUMNS[view],
      sort,
      renderActions,
      cardHeader: cardHeaderFor,
      empty: { iconName: VIEWS[view].icon, title: 'لا توجد بيانات بعد', hint: view === 'students' ? 'يظهر هنا تلقائياً كل من حالته «يدرس» في سجل الساكنة' : '' },
    });
  }

  async function all(table, sel, order) {
    let rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select(sel).order(order).order('id').range(from, from + 999);
      if (error) throw error;
      rows = rows.concat(data); if (data.length < 1000) return rows;
    }
  }
  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل البرامج...');
    try {
      [books, students, loans] = await Promise.all([
        all('book_stock', '*', 'title'),
        all('students', '*', 'full_name'),
        all('book_loans', '*, students(*), book_loan_items(*, books(title, subject))', 'receipt_no'),
      ]);
      loans.reverse(); loaded = true; render();
    } catch (e) {
      q('#listHost').innerHTML = errorState(e.message, 'data-retry');
      toast(e.message, 'err');
    }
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

  // name, grade, school and phone come from the douar register; only programme details are edited here
  function studentForm(id) {
    const s = students.find((x) => x.id === id); if (!s) return;
    const F = [['massar_id', 'رقم مسار (اختياري)'], ['birth_date', 'تاريخ الازدياد', 'date'], ['email', 'البريد الإلكتروني', 'email'], ['pickup_point', 'نقطة الركوب']];
    const { $, close } = form(`تعديل: ${esc(s.full_name)}`, F.map(([k, l, t]) => field(k, l, s[k], t)).join(''));
    $('#save').onclick = () => {
      const d = Object.fromEntries(F.map(([k]) => [k, $('#' + k).value.trim() || null]));
      d.massar_id = d.massar_id?.toUpperCase() || null;
      save($('#save'), close, () => write('students', id, d));
    };
  }

  function loanForm() {
    if (!enrolled().length || !books.some((b) => b.available > 0)) return toast('أضف تلميذاً وكتاباً متوفراً أولاً', 'err');
    const y = schoolYear();
    const labels = new Map();
    enrolled().forEach((s) => {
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
      const k = Math.min(210 / cv.width, 297 / cv.height);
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
  q('#nav').onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { view = v; sort = { key: '', dir: 'asc' }; q('#s').value = ''; render(); } };
  q('#add').onclick = () => ({ loans: loanForm, books: bookForm, students: studentForm })[view]();
  q('#listHost').onclick = async (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const holder = e.target.closest('[data-id]'), b = e.target.closest('button'); if (!holder || !b) return;
    const id = holder.dataset.id;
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
