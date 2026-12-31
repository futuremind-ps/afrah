import { useEffect, useState, type FormEvent } from 'react';
import { LAYOUT_LABEL, SLOT_LABEL, money, type Any } from './api';
import { Empty, ErrorState, Field, Spinner, useToast } from './ui';

export default function VenuePage({ slug }: { slug: string }) {
  const toast = useToast();
  const [data, setData] = useState<Any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Any>(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', date: '', slot: 'evening', guests: '300', hallId: '', message: '' });
  const [freeSlots, setFreeSlots] = useState<string[] | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    fetch(`/api/public/${slug}`)
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'القاعة غير موجودة'); return d; })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [slug]);

  useEffect(() => {
    if (!form.date || !form.hallId) { setFreeSlots(null); return; }
    fetch(`/api/public/${slug}/availability?hallId=${form.hallId}&date=${form.date}`)
      .then((r) => r.json())
      .then((d) => setFreeSlots(d.freeSlots ?? null))
      .catch(() => setFreeSlots(null));
  }, [slug, form.date, form.hallId]);

  if (error) return <div className="auth-wrap"><ErrorState text={error} /></div>;
  if (!data) return <Spinner />;
  const { venue, halls, packages, addons } = data;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const res = await fetch(`/api/public/${slug}/inquiry`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, guests: Number(form.guests) || 0, hallId: form.hallId ? Number(form.hallId) : undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'حدث خطأ غير متوقع');
      setSent(d); toast('وصلنا استفسارك — شكرًا لك');
    } catch (err) { toast((err as Error).message, 'err'); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <header className="venue-hero">
        <div className="brand">أفراح · Afrah</div>
        <h1>{venue.name}</h1>
        <p>{venue.description}</p>
        <p>{venue.city}{venue.address ? ` · ${venue.address}` : ''}{venue.phone ? <> · <span dir="ltr">{venue.phone}</span></> : null}</p>
      </header>
      <div className="portal-wrap">
        <h2 style={{ marginBottom: '1rem' }}>قاعاتنا</h2>
        {halls.length === 0 ? <Empty text="لا قاعات معروضة حاليًا" /> : (
          <div className="grid" style={{ marginBottom: '2rem' }}>
            {halls.map((h: Any) => (
              <div className="card" key={h.id}>
                <h3>{h.name}</h3>
                <p className="muted">{h.description}</p>
                <p>السعة: حتى {h.capacity} ضيف (طاولات عشاء){h.min_guests ? ` · حد أدنى ${h.min_guests}` : ''}</p>
                <p className="price-tag">{money(h.base_price_minor, venue.currency)}</p>
                <p className="muted">سعر أساسي — يختلف حسب اليوم والموسم</p>
              </div>
            ))}
          </div>
        )}
        <h2 style={{ marginBottom: '1rem' }}>باقات الضيافة</h2>
        {packages.length === 0 ? <Empty text="لا باقات معروضة حاليًا" /> : (
          <div className="grid" style={{ marginBottom: '2rem' }}>
            {packages.map((p: Any) => (
              <div className="card" key={p.id}>
                <h3>{p.name}</h3>
                <p className="muted">{p.description}</p>
                <p>{p.includes}</p>
                <p className="price-tag">{money(p.price_minor, venue.currency)}</p>
                <p className="muted">تشمل {p.included_guests} ضيف، و{money(p.per_guest_minor, venue.currency)} لكل ضيف إضافي</p>
              </div>
            ))}
          </div>
        )}
        {addons.length > 0 && <>
          <h2 style={{ marginBottom: '1rem' }}>إضافات اختيارية</h2>
          <div className="table-wrap" style={{ marginBottom: '2rem' }}><table><tbody>
            {addons.map((a: Any) => (
              <tr key={a.id}><td>{a.name}</td><td>{money(a.price_minor, venue.currency)}{a.per_guest ? ' / ضيف' : ''}</td></tr>
            ))}
          </tbody></table></div>
        </>}
        <h2 style={{ marginBottom: '1rem' }}>استفسر عن تاريخ</h2>
        {sent ? (
          <div className="card" style={{ textAlign: 'center' }}>
            <h3>شكرًا! وصلنا استفسارك</h3>
            <p className="muted">
              {sent.available === true && 'التاريخ والفترة اللذان اخترتهما متاحان حاليًا — سنتواصل معك لتأكيد الحجز.'}
              {sent.available === false && 'التاريخ أو الفترة المطلوبة محجوزة حاليًا — سنتواصل معك لاقتراح بدائل قريبة.'}
              {sent.available === null && 'سنتواصل معك قريبًا لتأكيد التوفر والتفاصيل.'}
            </p>
            <p className="muted">ملاحظة: هذا الاستفسار لا يحجز التاريخ — الحجز يُؤكَّد بعد التواصل والعربون.</p>
          </div>
        ) : (
          <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem' }}>
            <div className="form-grid">
              <Field label="الاسم"><input value={form.name} onChange={set('name')} required placeholder="اسمك الكريم" /></Field>
              <Field label="رقم الهاتف"><input value={form.phone} onChange={set('phone')} required dir="ltr" placeholder="0599…" /></Field>
              <Field label="البريد الإلكتروني (اختياري)"><input type="email" value={form.email} onChange={set('email')} dir="ltr" /></Field>
            </div>
            <div className="form-grid">
              <Field label="القاعة">
                <select value={form.hallId} onChange={set('hallId')}>
                  <option value="">أي قاعة / غير متأكد</option>
                  {halls.map((h: Any) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </Field>
              <Field label="تاريخ المناسبة"><input type="date" value={form.date} onChange={set('date')} /></Field>
              <Field label="الفترة">
                <select value={form.slot} onChange={set('slot')}>
                  {Object.entries(SLOT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="عدد الضيوف التقريبي"><input type="number" min="0" value={form.guests} onChange={set('guests')} /></Field>
            </div>
            {freeSlots && (
              <p className="muted">
                {freeSlots.length
                  ? `الفترات المتاحة في هذا التاريخ: ${freeSlots.map((s) => SLOT_LABEL[s]).join('، ')}`
                  : 'هذا التاريخ محجوز بالكامل في القاعة المختارة — جرّب تاريخًا آخر أو أرسل الاستفسار وسنقترح بدائل.'}
              </p>
            )}
            <Field label="رسالتك"><textarea value={form.message} onChange={set('message')} rows={3} placeholder="نوع المناسبة، أي تفاصيل تهمّك…" /></Field>
            <button className="btn" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'أرسل الاستفسار'}</button>
            <p className="muted">التوزيعات المتاحة: {Object.values(LAYOUT_LABEL).join('، ')}. الأسعار النهائية تُحسب حسب اليوم والموسم وعدد الضيوف.</p>
          </form>
        )}
        <p className="muted" style={{ textAlign: 'center', marginTop: '2rem' }}>
          تعمل بواسطة أفراح · Afrah — مشروع مفتوح المصدر من FutureMind Technologies
        </p>
      </div>
    </div>
  );
}
