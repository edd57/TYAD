// "Save to archive": keeps a private copy of a document (snapshot, unaffected by later edits of the source record).
import { sb } from '../supabase.js';
import { esc, toast, busy, fmtDate, toDateInput } from '../ui.js';

export const CATEGORIES = { general: 'التقارير العامة', letters: 'المراسلات والوثائق', donations: 'التبرعات', expenses: 'المصاريف', activities: 'الأنشطة', members: 'المنخرطون', programs: 'البرامج' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };

/** file: Blob or URL. meta: { category, title, sourceKey, date }. Returns true when saved. */
export async function saveToArchive(file, { category, title, sourceKey = null, date }) {
  try {
    if (sourceKey) {
      const { data: old, error } = await sb.from('archive_docs').select('created_at').eq('source_key', sourceKey).order('created_at', { ascending: false }).limit(1);
      if (error) throw error;
      if (old.length && !confirm(`هذه الوثيقة محفوظة في الأرشيف منذ ${fmtDate(old[0].created_at)}. حفظ نسخة جديدة؟`)) return false;
    }
    let blob = file;
    if (typeof file === 'string') {
      const res = await fetch(file);
      if (!res.ok) throw new Error('تعذر قراءة الملف');
      blob = await res.blob();
    }
    const type = EXT[blob.type] ? blob.type : 'application/pdf';
    const path = `${category}/${crypto.randomUUID()}.${EXT[type]}`;
    const up = await sb.storage.from('archive').upload(path, blob, { contentType: type });
    if (up.error) throw up.error;
    const { data: { user } } = await sb.auth.getUser();
    const { data: me } = await sb.from('profiles').select('full_name, email').eq('id', user.id).single();
    const { error } = await sb.from('archive_docs').insert({ category, title, path, source_key: sourceKey, doc_date: date ? toDateInput(date) : toDateInput(), created_by_name: me?.full_name || me?.email || null });
    if (error) throw error;
    toast('تم الحفظ في الأرشيف');
    return true;
  } catch (e) { console.error(e); toast('تعذر الحفظ في الأرشيف: ' + (e.message || e), 'err'); return false; }
}

/** Small bar shown after a document was downloaded directly (no preview window). */
export function offerArchive(blob, meta) {
  document.getElementById('archiveOffer')?.remove();
  const box = document.createElement('div');
  box.id = 'archiveOffer';
  box.className = 'fixed bottom-3 inset-x-3 sm:mx-auto sm:max-w-md z-[90] bg-white border-2 border-tyadBlue rounded-2xl shadow-2xl p-3 space-y-2';
  box.innerHTML = `<p class="text-xs font-bold text-tyadDark">${esc(meta.title)}</p>
    <div class="flex gap-2"><button data-save class="btn btn-add flex-1"><i class="fa-solid fa-box-archive"></i> حفظ في الأرشيف</button><button data-no class="btn btn-secondary">لا، شكراً</button></div>`;
  box.querySelector('[data-no]').onclick = () => box.remove();
  const btn = box.querySelector('[data-save]');
  btn.onclick = async () => { busy(btn, true, 'جارٍ الحفظ...'); if (await saveToArchive(blob, meta)) box.remove(); else busy(btn, false); };
  document.body.append(box);
}
