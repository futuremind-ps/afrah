const TOKEN_KEY = 'afrah-token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export async function api<T = Any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'حدث خطأ غير متوقع');
  return data;
}
export async function downloadCsv(path: string, filename: string) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('تعذّر تنزيل التقرير');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
export const money = (minor: number, currency = 'ILS') => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${((minor ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${symbol}`;
};
export const toMinor = (v: string) => Math.round((parseFloat(v) || 0) * 100);
export const STATUS_LABEL: Record<string, string> = {
  tentative: 'حجز مبدئي', confirmed: 'مؤكد', completed: 'تمّت المناسبة', cancelled: 'ملغي',
  paid: 'مدفوع', partial: 'جزئي', due: 'مستحق', overdue: 'متأخر',
  new: 'جديد', contacted: 'تم التواصل', converted: 'تحوّل لعميل', closed: 'مغلق',
  pending: 'بانتظار التأكيد', done: 'منجز',
};
export const SLOT_LABEL: Record<string, string> = {
  morning: 'صباحي', afternoon: 'بعد الظهر', evening: 'مسائي', full_day: 'يوم كامل',
};
export const LAYOUT_LABEL: Record<string, string> = {
  banquet: 'طاولات عشاء', theatre: 'كراسٍ (مسرحي)', mixed: 'مختلط', standing: 'وقوف',
};
export const SEASON_LABEL: Record<string, string> = {
  peak: 'موسم ذروة', low: 'موسم هادئ', regular: 'موسم عادي',
};
export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const EVENT_TYPES = ['زفاف', 'خطوبة', 'حنّة', 'عيد ميلاد', 'تخرّج', 'مؤتمر', 'مناسبة أخرى'];
