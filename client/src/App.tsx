import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  EVENT_TYPES, LAYOUT_LABEL, SEASON_LABEL, SLOT_LABEL, STATUS_LABEL, WEEKDAYS,
  api, downloadCsv, getToken, money, setToken, toMinor, type Any,
} from './api';
import { Badge, Empty, ErrorState, Field, Modal, Spinner, Stat, ToastProvider, useToast } from './ui';
import VenuePage from './VenuePage';

function useLoad<T = Any>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true; setError('');
    api<T>(path).then((d) => live && setData(d)).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, reload, loading: !data && !error };
}
const errToast = (toast: (t: string, k?: 'ok' | 'err') => void) => (e: unknown) => toast((e as Error).message, 'err');
const todayStr = () => new Date().toISOString().slice(0, 10);

const FEATURES: [string, string, string][] = [
  ['📅', 'لا حجز مزدوج أبدًا', 'القاعة والتاريخ والفترة محمية: الحجز الكامل لليوم يغلق كل الفترات، والإلغاء يحرّر الموعد فورًا.'],
  ['💎', 'تسعير حسب اليوم والموسم', 'أسعار نهاية الأسبوع وموسم الذروة والموسم الهادئ تُحسب تلقائيًا على القاعة والباقة — والضيافة بسعرها الثابت.'],
  ['🧾', 'عربون وأقساط واضحة', 'عربون بنسبة قابلة للضبط، وأقساط لا تتجاوز أسبوعًا قبل المناسبة، وسياسة إلغاء واسترداد بدرجات معلنة.'],
  ['🎻', 'تنسيق المورّدين', 'قائمة مهام تُولَّد من تاريخ الحفل: تأكيدات قبل شهر، وجدول وصول يوم المناسبة للمصوّر والدي جي والزينة.'],
  ['🌐', 'صفحة قاعة عامة', 'رابط /venue/اسم-قاعتك يعرض القاعات والباقات ويستقبل استفسارات التواريخ مع فحص توفر فوري.'],
  ['📊', 'إيراد بلا مفاجآت', 'قيمة الحجوزات القادمة، المحصّل مقابل المستحق والمتأخر، وتقارير CSV بالعربية.'],
];

function Landing({ go }: { go: (v: 'login' | 'register') => void }) {
  return (
    <div className="hero">
      <div className="brand">أفراح · Afrah</div>
      <h1>قاعتك تُدار <span>بالعربية</span>،<br />بدون حجز مزدوج ولا فوضى موسم</h1>
      <p>قاعات وباقات ضيافة وعربون وأقساط ومورّدون واستفسارات من صفحة عامة — نظام واحد عربي أولًا (RTL) مصمم لواقع قاعات الأفراح في فلسطين والمنطقة: نقدًا، بالهاتف، وبموسم صيف مزدحم.</p>
      <div className="actions">
        <button className="btn" onClick={() => go('register')}>أنشئ قاعتك مجانًا</button>
        <button className="btn ghost" onClick={() => go('login')}>تسجيل الدخول</button>
        <a className="btn ghost" href="/venue/yasmin-hall">جرّب صفحة قاعة تجريبية</a>
      </div>
      <div className="grid">
        {FEATURES.map(([icon, title, text]) => (
          <div className="card feature" key={title}><div className="icon">{icon}</div><h3>{title}</h3><p className="muted">{text}</p></div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: '2.5rem' }}>FutureMind Technologies · مشروع مفتوح المصدر (MIT) · بيانات العرض خيالية بالكامل</p>
    </div>
  );
}

function AuthForm({ mode, go, onDone }: { mode: 'login' | 'register'; go: (v: 'landing' | 'login' | 'register') => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ venueName: '', slug: '', city: '', name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api(`/api/auth/${mode}`, { method: 'POST', body: form });
      setToken(r.token); toast(mode === 'register' ? 'أهلًا بك في أفراح!' : 'مرحبًا بعودتك'); onDone();
    } catch (err) { errToast(toast)(err); } finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap">
      <button className="btn ghost small" onClick={() => go('landing')}>→ الرئيسية</button>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem', marginTop: '1rem' }}>
        <h2>{mode === 'register' ? 'إنشاء حساب قاعة جديد' : 'تسجيل الدخول'}</h2>
        {mode === 'register' && <>
          <Field label="اسم القاعة"><input value={form.venueName} onChange={set('venueName')} required placeholder="قاعة الياسمين للأفراح" /></Field>
          <Field label="رابط القاعة (إنجليزي)"><input value={form.slug} onChange={set('slug')} required dir="ltr" placeholder="my-hall" /></Field>
          <div className="form-grid">
            <Field label="المدينة"><input value={form.city} onChange={set('city')} /></Field>
            <Field label="اسمك"><input value={form.name} onChange={set('name')} required /></Field>
          </div>
        </>}
        <Field label="البريد الإلكتروني"><input type="email" value={form.email} onChange={set('email')} required dir="ltr" placeholder="you@hall.ps" /></Field>
        <Field label="كلمة المرور"><input type="password" value={form.password} onChange={set('password')} required dir="ltr" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ…' : mode === 'register' ? 'إنشاء القاعة' : 'دخول'}</button>
        {mode === 'login'
          ? <p className="muted">حساب تجريبي خيالي: <span dir="ltr">demo@afrah.app / demo1234</span> · لا حساب بعد؟ <a href="#" onClick={(e) => { e.preventDefault(); go('register'); }}>أنشئ قاعتك</a></p>
          : <p className="muted">لديك حساب؟ <a href="#" onClick={(e) => { e.preventDefault(); go('login'); }}>سجّل الدخول</a></p>}
      </form>
    </div>
  );
}

type Page = 'dashboard' | 'bookings' | 'clients' | 'catalog' | 'inquiries' | 'reports' | 'settings';
const NAV: [Page, string][] = [
  ['dashboard', '🏠 لوحة التحكم'], ['bookings', '📅 الحجوزات'], ['clients', '💑 العملاء'],
  ['catalog', '🏛️ القاعات والباقات'], ['inquiries', '✉️ الاستفسارات'],
  ['reports', '📊 التقارير والدفعات'], ['settings', '⚙️ الإعدادات'],
];

export default function App() {
  return <ToastProvider><Root /></ToastProvider>;
}

function Root() {
  const venueMatch = window.location.pathname.match(/^\/venue\/([^/]+)/);
  const [view, setView] = useState<'landing' | 'login' | 'register'>('landing');
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [page, setPage] = useState<Page>('dashboard');
  const [bookingId, setBookingId] = useState<number | null>(null);
  const me = useLoad(authed ? '/api/me' : '/api/health', [authed]);
  if (venueMatch) return <VenuePage slug={decodeURIComponent(venueMatch[1])} />;
  if (!authed) return view === 'landing'
    ? <Landing go={setView} />
    : <AuthForm mode={view} go={setView} onDone={() => setAuthed(true)} />;
  if (me.loading) return <Spinner />;
  if (me.error || !me.data?.venue) {
    return <div className="auth-wrap"><ErrorState text="انتهت الجلسة — سجّل الدخول مجددًا" />
      <button className="btn" onClick={() => { setToken(''); setAuthed(false); setView('login'); }}>تسجيل الدخول</button></div>;
  }
  const venue = me.data.venue;
  const openBooking = (id: number) => { setBookingId(id); setPage('bookings'); };
  const pages: Record<Page, ReactNode> = {
    dashboard: <Dashboard venue={venue} openBooking={openBooking} go={setPage} />,
    bookings: bookingId
      ? <BookingDetail id={bookingId} venue={venue} back={() => setBookingId(null)} />
      : <Bookings venue={venue} openBooking={openBooking} />,
    clients: <Clients venue={venue} openBooking={openBooking} />,
    catalog: <Catalog venue={venue} />,
    inquiries: <Inquiries />,
    reports: <Reports venue={venue} />,
    settings: <Settings venue={venue} reloadMe={me.reload} />,
  };
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">أفراح<small>{venue.name}</small></div>
        {NAV.map(([p, label]) => (
          <button key={p} className={`nav-btn ${page === p ? 'active' : ''}`}
            onClick={() => { setPage(p); if (p !== 'bookings') setBookingId(null); }}>{label}</button>
        ))}
        <div className="spacer" style={{ flex: 1 }} />
        <a className="nav-btn" href={`/venue/${venue.slug}`} target="_blank" rel="noreferrer">🌐 صفحتي العامة</a>
        <button className="nav-btn" onClick={() => { setToken(''); setAuthed(false); setView('landing'); }}>
          🚪 <span className="logout-label">تسجيل الخروج</span>
        </button>
      </aside>
      <main className="main">{pages[page]}</main>
    </div>
  );
}

function Dashboard({ venue, openBooking, go }: { venue: Any; openBooking: (id: number) => void; go: (p: Page) => void }) {
  const { data, error, loading, reload } = useLoad('/api/dashboard');
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState text={error} retry={reload} />;
  const r = data.revenue;
  return (
    <div>
      <div className="page-head"><h1>لوحة التحكم</h1>
        <button className="btn" onClick={() => go('bookings')}>+ حجز جديد</button></div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="مناسبات هذا الشهر" value={r.thisMonthEvents} hint={`قادمة خلال ٣٠ يومًا: ${r.upcoming30}`} />
        <Stat label="قيمة الحجوزات القادمة" value={money(r.pipelineMinor, venue.currency)} hint={`مؤكدة ${r.confirmedCount} · مبدئية ${r.tentativeCount}`} />
        <Stat label="المحصّل" value={money(r.collectedMinor, venue.currency)} hint={`هذا الشهر: ${money(data.collectedThisMonth, venue.currency)}`} />
        <Stat label="المستحق" value={money(r.outstandingMinor, venue.currency)} hint={r.overdueMinor ? `منها متأخر: ${money(r.overdueMinor, venue.currency)}` : 'لا متأخرات'} />
        <Stat label="استفسارات جديدة" value={data.newInquiries} hint="من الصفحة العامة" />
        <Stat label="العملاء" value={data.totalClients} hint={`إجمالي الحجوزات: ${data.totalBookings}`} />
      </div>
      <div className="grid2">
        <div className="card">
          <h3>المناسبات القادمة</h3>
          {data.upcoming.length === 0 ? <Empty text="لا مناسبات قادمة — أنشئ أول حجز" /> : (
            <table><tbody>
              {data.upcoming.map((b: Any) => (
                <tr key={b.id}>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); openBooking(b.id); }}>{b.clientName}</a>
                    <div className="muted">{b.event_type} · {b.hallName} · {b.guests} ضيف</div></td>
                  <td>{b.date}<div className="muted">{SLOT_LABEL[b.slot]} · بعد {b.daysUntil} يوم</div></td>
                  <td><Badge status={b.status} />
                    {b.balanceMinor > 0 && <div className="muted">متبقٍ {money(b.balanceMinor, venue.currency)}</div>}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
        <div className="card">
          <h3>مهام مستحقة قريبًا</h3>
          {data.tasksDue.length === 0 ? <Empty text="لا مهام مستحقة هذا الأسبوع" /> : (
            <table><tbody>
              {data.tasksDue.map((t: Any) => (
                <tr key={t.id}><td>{t.title}<div className="muted">{t.booking_code} · مناسبة {t.event_date}</div></td>
                  <td>{t.due_date}<div className="muted">{t.due_time}</div></td></tr>
              ))}
            </tbody></table>
          )}
          <h3 style={{ marginTop: '1.2rem' }}>الأشهر القادمة</h3>
          {data.byMonth.length === 0 ? <p className="muted">لا حجوزات مستقبلية بعد</p> : (
            <table><tbody>
              {data.byMonth.map((m: Any) => (
                <tr key={m.month}><td dir="ltr">{m.month}</td><td>{m.events} مناسبة</td><td>{money(m.total_minor, venue.currency)}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
    </div>
  );
}

function Bookings({ venue, openBooking }: { venue: Any; openBooking: (id: number) => void }) {
  const [mode, setMode] = useState<'calendar' | 'list'>('calendar');
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const path = mode === 'calendar'
    ? `/api/bookings?from=${from}&to=${to}`
    : `/api/bookings?q=${encodeURIComponent(q)}${status ? `&status=${status}` : ''}`;
  const { data, error, loading, reload } = useLoad(path, [mode, month, q, status]);
  const shiftMonth = (d: number) => {
    const dt = new Date(Date.UTC(y, m - 1 + d, 1));
    setMonth(dt.toISOString().slice(0, 7));
  };
  const bookings: Any[] = data?.bookings ?? [];
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];
  return (
    <div>
      <div className="page-head"><h1>الحجوزات</h1>
        <button className="btn" onClick={() => setShowNew(true)}>+ حجز جديد</button></div>
      <div className="tabs">
        <button className={`tab ${mode === 'calendar' ? 'active' : ''}`} onClick={() => setMode('calendar')}>📅 تقويم</button>
        <button className={`tab ${mode === 'list' ? 'active' : ''}`} onClick={() => setMode('list')}>☰ قائمة وبحث</button>
      </div>
      {mode === 'calendar' ? (
        <div className="toolbar">
          <button className="btn ghost" onClick={() => shiftMonth(-1)}>→ الشهر السابق</button>
          <strong style={{ textAlign: 'center', alignSelf: 'center' }} dir="ltr">{month}</strong>
          <button className="btn ghost" onClick={() => shiftMonth(1)}>الشهر التالي ←</button>
        </div>
      ) : (
        <div className="toolbar">
          <input placeholder="ابحث بالعميل أو الكود أو القاعة…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">كل الحالات</option>
            {['tentative', 'confirmed', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
      )}
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : mode === 'calendar' ? (
          <div className="calendar">
            {WEEKDAYS.map((d) => <div key={d} className="cal-head">{d}</div>)}
            {cells.map((date, i) => (
              <div key={i} className={`cal-day ${date === todayStr() ? 'today' : ''} ${!date ? 'out' : ''}`}>
                {date && <>
                  <div className="cal-num">{Number(date.slice(8))}</div>
                  {bookings.filter((b) => b.date === date).map((b) => (
                    <button key={b.id} className={`cal-event ${b.status}`} onClick={() => openBooking(b.id)}
                      title={`${b.clientName} · ${b.hallName}`}>
                      {SLOT_LABEL[b.slot]} · {b.event_type} · {b.clientName}
                    </button>
                  ))}
                </>}
              </div>
            ))}
          </div>
        ) : bookings.length === 0 ? <Empty text="لا حجوزات مطابقة" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>العميل</th><th>المناسبة</th><th>القاعة</th><th>الضيوف</th><th>الإجمالي</th><th>المتبقي</th><th>الحالة</th></tr></thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td>{b.date}<div className="muted">{SLOT_LABEL[b.slot]} · {b.code}</div></td>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); openBooking(b.id); }}>{b.clientName}</a>
                    {b.partnerName && <div className="muted">و{b.partnerName}</div>}</td>
                  <td>{b.event_type}</td><td>{b.hallName}</td><td>{b.guests}</td>
                  <td>{money(b.total_minor, venue.currency)}</td>
                  <td>{b.balanceMinor ? money(b.balanceMinor, venue.currency) : '—'}</td>
                  <td><Badge status={b.status} /></td>
                </tr>
              ))}
            </tbody></table></div>
        )}
      {showNew && <NewBooking venue={venue} onClose={() => setShowNew(false)}
        onCreated={(id) => { setShowNew(false); openBooking(id); }} />}
    </div>
  );
}

function NewBooking({ venue, onClose, onCreated }: { venue: Any; onClose: () => void; onCreated: (id: number) => void }) {
  const toast = useToast();
  const halls = useLoad('/api/halls');
  const packages = useLoad('/api/packages');
  const addons = useLoad('/api/addons');
  const clients = useLoad('/api/clients');
  const [form, setForm] = useState({
    clientId: '', hallId: '', packageId: '', date: '', slot: 'evening', startTime: '19:00',
    guests: '300', layout: 'banquet', eventType: 'زفاف', status: 'tentative', installments: '2', notes: '',
  });
  const [pickedAddons, setPickedAddons] = useState<number[]>([]);
  const [quote, setQuote] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const payload = () => ({
    clientId: Number(form.clientId), hallId: Number(form.hallId),
    packageId: form.packageId ? Number(form.packageId) : undefined,
    date: form.date, slot: form.slot, startTime: form.startTime,
    guests: Number(form.guests), layout: form.layout, eventType: form.eventType,
    status: form.status, installments: Number(form.installments), notes: form.notes,
    addons: pickedAddons.map((addonId) => ({ addonId, qty: 1 })),
  });
  const preview = async () => {
    try { setQuote(await api('/api/quote', { method: 'POST', body: payload() })); }
    catch (e) { errToast(toast)(e); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api('/api/bookings', { method: 'POST', body: payload() });
      toast(`تم إنشاء الحجز ${r.booking.code}`); onCreated(r.booking.id);
    } catch (err) { errToast(toast)(err); } finally { setBusy(false); }
  };
  const active = (rows: Any[] | undefined) => (rows ?? []).filter((r) => r.active);
  return (
    <Modal title="حجز جديد" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="العميل">
            <select value={form.clientId} onChange={set('clientId')} required>
              <option value="">اختر العميل…</option>
              {(clients.data?.clients ?? []).map((c: Any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></Field>
          <Field label="نوع المناسبة">
            <select value={form.eventType} onChange={set('eventType')}>
              {EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select></Field>
          <Field label="القاعة">
            <select value={form.hallId} onChange={set('hallId')} required>
              <option value="">اختر القاعة…</option>
              {active(halls.data?.halls).map((h: Any) => <option key={h.id} value={h.id}>{h.name} (حتى {h.capacity})</option>)}
            </select></Field>
          <Field label="الباقة">
            <select value={form.packageId} onChange={set('packageId')}>
              <option value="">بدون باقة (قاعة فقط)</option>
              {active(packages.data?.packages).map((p: Any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></Field>
          <Field label="التاريخ"><input type="date" value={form.date} onChange={set('date')} required /></Field>
          <Field label="الفترة">
            <select value={form.slot} onChange={set('slot')}>
              {Object.entries(SLOT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></Field>
          <Field label="وقت البدء"><input type="time" value={form.startTime} onChange={set('startTime')} /></Field>
          <Field label="عدد الضيوف"><input type="number" min="1" value={form.guests} onChange={set('guests')} required /></Field>
          <Field label="التوزيع">
            <select value={form.layout} onChange={set('layout')}>
              {Object.entries(LAYOUT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></Field>
          <Field label="الحالة">
            <select value={form.status} onChange={set('status')}>
              <option value="tentative">حجز مبدئي</option><option value="confirmed">مؤكد</option>
            </select></Field>
          <Field label="أقساط بعد العربون"><input type="number" min="1" max="12" value={form.installments} onChange={set('installments')} /></Field>
        </div>
        {active(addons.data?.addons).length > 0 && (
          <div>
            <strong>إضافات</strong>
            {active(addons.data?.addons).map((a: Any) => (
              <label key={a.id} className="check-line">
                <input type="checkbox" checked={pickedAddons.includes(a.id)}
                  onChange={(e) => setPickedAddons(e.target.checked ? [...pickedAddons, a.id] : pickedAddons.filter((x) => x !== a.id))} />
                {a.name} — {money(a.price_minor, venue.currency)}{a.per_guest ? ' / ضيف' : ''}
              </label>
            ))}
          </div>
        )}
        <Field label="ملاحظات"><textarea value={form.notes} onChange={set('notes')} rows={2} /></Field>
        {quote && (
          <div className="card" style={{ background: 'var(--panel2)' }}>
            <p>
              {quote.quote.pricing.isWeekend ? 'نهاية أسبوع · ' : ''}{SEASON_LABEL[quote.quote.pricing.season]}
              {' '}— معامل التسعير {quote.quote.pricing.combinedPct}٪ على القاعة والباقة
            </p>
            <table><tbody>
              <tr><td>القاعة</td><td>{money(quote.quote.hallMinor, venue.currency)}</td></tr>
              <tr><td>الباقة</td><td>{money(quote.quote.packageMinor, venue.currency)}</td></tr>
              <tr><td>ضيوف إضافيون ({quote.quote.extraGuests})</td><td>{money(quote.quote.perGuestTotalMinor, venue.currency)}</td></tr>
              <tr><td>إضافات</td><td>{money(quote.quote.addonsMinor, venue.currency)}</td></tr>
              <tr><td><strong>الإجمالي</strong></td><td><strong>{money(quote.quote.totalMinor, venue.currency)}</strong></td></tr>
            </tbody></table>
            <p className="muted">
              السعة الفعلية {quote.capacity.effectiveCapacity} ({quote.capacity.utilizationPct}٪ إشغال) ·
              طاولات {quote.tables} · طاقم مقترح {quote.staff} ·
              {quote.available ? ' الموعد متاح ✓' : ' الموعد محجوز ✗ — فترات متاحة: ' + quote.freeSlots.map((s: string) => SLOT_LABEL[s]).join('، ')}
              {!quote.capacity.ok && ` · ${quote.capacity.message}`}
            </p>
          </div>
        )}
        <div className="row-actions">
          <button type="button" className="btn ghost" onClick={preview}>احسب السعر والتوفر</button>
          <button className="btn" disabled={busy}>{busy ? 'جارٍ…' : 'إنشاء الحجز'}</button>
        </div>
      </form>
    </Modal>
  );
}

function BookingDetail({ id, venue, back }: { id: number; venue: Any; back: () => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(`/api/bookings/${id}`);
  const vendors = useLoad('/api/vendors');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [receipt, setReceipt] = useState<Any>(null);
  const [summary, setSummary] = useState<Any>(null);
  const [refund, setRefund] = useState<Any>(null);
  const [newTask, setNewTask] = useState('');
  const [vendorPick, setVendorPick] = useState('');
  const [vendorArrival, setVendorArrival] = useState('16:00');
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState text={error} retry={reload} />;
  const b = data.booking;
  const act = async (fn: () => Promise<Any>, msg: string) => {
    try { const r = await fn(); toast(msg); reload(); return r; }
    catch (e) { errToast(toast)(e); return null; }
  };
  const pay = async (e: FormEvent) => {
    e.preventDefault();
    const r = await act(() => api(`/api/bookings/${id}/payments`, {
      method: 'POST', body: { amountMinor: toMinor(payAmount), method: payMethod },
    }), 'تم تسجيل الدفعة');
    if (r) { setReceipt(r); setPayAmount(''); }
  };
  const showSummary = async () => {
    try { setSummary(await api(`/api/bookings/${id}/summary`)); } catch (e) { errToast(toast)(e); }
  };
  const showRefund = async () => {
    try { setRefund(await api(`/api/bookings/${id}/refund-preview`)); } catch (e) { errToast(toast)(e); }
  };
  const cancel = async () => {
    const reason = window.prompt('سبب الإلغاء (اختياري):') ?? '';
    const r = await act(() => api(`/api/bookings/${id}/cancel`, { method: 'POST', body: { reason } }), 'أُلغي الحجز');
    if (r) { setRefund(null); toast(`المسترد: ${money(r.refund.refundMinor, venue.currency)} (${r.refund.refundPct}٪)`); }
  };
  return (
    <div>
      <div className="page-head">
        <div>
          <button className="btn ghost small" onClick={back}>→ الحجوزات</button>
          <h1 style={{ marginTop: '.5rem' }}>{b.event_type} {b.clientName}{b.partnerName ? ` و${b.partnerName}` : ''}</h1>
          <p className="muted">{b.code} · {b.date} · {SLOT_LABEL[b.slot]} {b.start_time} · {b.hallName} · {b.guests} ضيف ({LAYOUT_LABEL[b.layout]})</p>
        </div>
        <Badge status={b.status} />
      </div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="الإجمالي" value={money(b.total_minor, venue.currency)}
          hint={`${b.weekend_pct > 100 ? 'نهاية أسبوع · ' : ''}${SEASON_LABEL[b.season] ?? b.season}`} />
        <Stat label="المدفوع" value={money(b.paidMinor, venue.currency)} hint={b.overdueMinor ? `متأخر: ${money(b.overdueMinor, venue.currency)}` : 'لا متأخرات'} />
        <Stat label="المتبقي" value={money(b.balanceMinor, venue.currency)} hint={b.daysUntil >= 0 ? `المناسبة بعد ${b.daysUntil} يوم` : 'المناسبة مضت'} />
        <Stat label="الطاولات / الطاقم" value={`${b.tables} / ${b.staff}`} hint={`سعة فعلية ${b.effectiveCapacity}`} />
        <Stat label="المهام" value={`${b.tasksDone}/${b.tasksTotal}`} hint="من قائمة التنسيق" />
      </div>
      <div className="row-actions" style={{ marginBottom: '1rem' }}>
        {b.status === 'tentative' && <button className="btn" onClick={() => act(() => api(`/api/bookings/${id}`, { method: 'PATCH', body: { status: 'confirmed' } }), 'تم تأكيد الحجز')}>تأكيد الحجز</button>}
        {b.status === 'confirmed' && <button className="btn ghost" onClick={() => act(() => api(`/api/bookings/${id}`, { method: 'PATCH', body: { status: 'completed' } }), 'سُجّلت المناسبة كمنتهية')}>تمّت المناسبة</button>}
        <button className="btn ghost" onClick={showSummary}>🖨️ ملخص قابل للطباعة + QR</button>
        {b.status !== 'cancelled' && b.status !== 'completed' && <>
          <button className="btn ghost" onClick={showRefund}>معاينة الاسترداد عند الإلغاء</button>
          <button className="btn danger" onClick={cancel}>إلغاء الحجز</button>
        </>}
      </div>
      {refund && (
        <div className="card" style={{ marginBottom: '1rem', borderColor: 'var(--red)' }}>
          <h3>سياسة الإلغاء اليوم</h3>
          <p>قبل المناسبة بـ{refund.refund.daysBefore} يوم: يُسترد {refund.refund.refundPct}٪ مما دُفع
            ({money(refund.paidMinor, venue.currency)}) = <strong>{money(refund.refund.refundMinor, venue.currency)}</strong>،
            ويُحتفظ بـ{money(refund.refund.retainedMinor, venue.currency)}.
            الدرجات: ٩٠+ يوم ١٠٠٪ · ٦٠+ ٧٥٪ · ٣٠+ ٥٠٪ · ١٤+ ٢٥٪ · أقل من ذلك ٠٪.</p>
        </div>
      )}
      {b.status === 'cancelled' && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h3>حجز ملغي</h3>
          <p className="muted">السبب: {b.cancel_reason || '—'} · المسترد المسجّل: {money(b.refund_minor, venue.currency)}.
            الاسترداد الفعلي يتم خارج النظام (نقدًا/تحويلًا) — أفراح يسجّل الرقم فقط.</p>
        </div>
      )}
      <div className="grid2">
        <div className="card">
          <h3>تفصيل السعر</h3>
          <table><tbody>
            <tr><td>القاعة (بعد معامل اليوم/الموسم)</td><td>{money(b.hall_minor, venue.currency)}</td></tr>
            <tr><td>الباقة{b.packageName ? ` — ${b.packageName}` : ''}</td><td>{money(b.package_minor, venue.currency)}</td></tr>
            <tr><td>ضيوف إضافيون</td><td>{money(b.per_guest_minor, venue.currency)}</td></tr>
            <tr><td>إضافات</td><td>{money(b.addons_minor, venue.currency)}</td></tr>
            {b.discount_minor > 0 && <tr><td>خصم</td><td>−{money(b.discount_minor, venue.currency)}</td></tr>}
            <tr><td><strong>الإجمالي</strong></td><td><strong>{money(b.total_minor, venue.currency)}</strong></td></tr>
          </tbody></table>
          {data.addons.length > 0 && <>
            <h3 style={{ marginTop: '1rem' }}>الإضافات المختارة</h3>
            <table><tbody>
              {data.addons.map((a: Any) => <tr key={a.id}><td>{a.name}{a.per_guest ? ' (للضيف)' : ''}</td><td>{money(a.total_minor, venue.currency)}</td></tr>)}
            </tbody></table>
          </>}
          {b.notes && <p className="muted" style={{ marginTop: '.8rem' }}>ملاحظات: {b.notes}</p>}
        </div>
        <div className="card">
          <h3>العربون والأقساط</h3>
          <table>
            <thead><tr><th>الدفعة</th><th>الاستحقاق</th><th>المبلغ</th><th>المدفوع</th><th>الحالة</th></tr></thead>
            <tbody>
              {b.installments.map((i: Any) => (
                <tr key={i.id}><td>{i.label}</td><td>{i.due_date}</td>
                  <td>{money(i.amount_minor, venue.currency)}</td><td>{money(i.paid_minor, venue.currency)}</td>
                  <td><Badge status={i.status} /></td></tr>
              ))}
            </tbody></table>
          {b.status !== 'cancelled' && b.balanceMinor > 0 && (
            <form onSubmit={pay} className="toolbar" style={{ marginTop: '1rem' }}>
              <input type="number" step="0.01" min="0" placeholder="مبلغ الدفعة" value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)} required />
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                <option value="cash">نقدًا</option><option value="transfer">تحويل</option>
                <option value="card">بطاقة</option><option value="check">شيك</option>
              </select>
              <button className="btn">تسجيل دفعة</button>
            </form>
          )}
          {data.payments.length > 0 && <>
            <h3 style={{ marginTop: '1rem' }}>الدفعات المسجّلة</h3>
            <table><tbody>
              {data.payments.map((p: Any) => (
                <tr key={p.id}><td dir="ltr">{String(p.paid_at).slice(0, 10)}</td>
                  <td>{money(p.amount_minor, venue.currency)}</td><td className="muted">{p.method} · {p.receipt_code}</td></tr>
              ))}
            </tbody></table>
          </>}
        </div>
        <div className="card">
          <h3>قائمة مهام التنسيق</h3>
          <div className="progress" style={{ marginBottom: '.8rem' }}>
            <div style={{ width: `${b.tasksTotal ? (b.tasksDone / b.tasksTotal) * 100 : 0}%` }} />
          </div>
          {data.tasks.map((t: Any) => (
            <label key={t.id} className="check-line">
              <input type="checkbox" checked={Boolean(t.done)}
                onChange={(e) => act(() => api(`/api/tasks/${t.id}`, { method: 'PATCH', body: { done: e.target.checked } }), 'حُدّثت المهمة')} />
              <span className={t.done ? 'done-line' : ''}>{t.title}</span>
              <span className="muted" style={{ marginInlineStart: 'auto' }}>{t.due_date} {t.due_time}</span>
            </label>
          ))}
          <form className="toolbar" style={{ marginTop: '.8rem' }} onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api(`/api/bookings/${id}/tasks`, { method: 'POST', body: { title: newTask, dueDate: b.date } }), 'أُضيفت المهمة')) setNewTask('');
          }}>
            <input placeholder="مهمة جديدة…" value={newTask} onChange={(e) => setNewTask(e.target.value)} required />
            <button className="btn ghost">إضافة</button>
          </form>
        </div>
        <div className="card">
          <h3>مورّدو هذه المناسبة</h3>
          {data.vendors.length === 0 ? <Empty text="لا مورّدين مرتبطين بعد" /> : (
            <table><tbody>
              {data.vendors.map((v: Any) => (
                <tr key={v.id}>
                  <td>{v.vendor_name}<div className="muted">{v.category}{v.phone ? ` · ${v.phone}` : ''}</div></td>
                  <td>وصول {v.arrival_time || '—'}<div className="muted">{money(v.cost_minor, venue.currency)}</div></td>
                  <td><Badge status={v.status} /></td>
                  <td><div className="row-actions">
                    {v.status === 'pending' && <button className="btn small ghost"
                      onClick={() => act(() => api(`/api/booking-vendors/${v.id}`, { method: 'PATCH', body: { status: 'confirmed' } }), 'تم تأكيد المورّد')}>تأكيد</button>}
                    <button className="btn small danger"
                      onClick={() => act(() => api(`/api/booking-vendors/${v.id}`, { method: 'DELETE' }), 'أُزيل المورّد')}>إزالة</button>
                  </div></td>
                </tr>
              ))}
            </tbody></table>
          )}
          <form className="toolbar" style={{ marginTop: '1rem' }} onSubmit={async (e) => {
            e.preventDefault();
            await act(() => api(`/api/bookings/${id}/vendors`, {
              method: 'POST', body: { vendorId: Number(vendorPick), arrivalTime: vendorArrival },
            }), 'ارتبط المورّد بالحجز');
          }}>
            <select value={vendorPick} onChange={(e) => setVendorPick(e.target.value)} required>
              <option value="">اختر مورّدًا…</option>
              {(vendors.data?.vendors ?? []).filter((v: Any) => v.active).map((v: Any) =>
                <option key={v.id} value={v.id}>{v.name} — {v.category}</option>)}
            </select>
            <input type="time" value={vendorArrival} onChange={(e) => setVendorArrival(e.target.value)} />
            <button className="btn ghost">ربط</button>
          </form>
        </div>
      </div>
      {receipt && (
        <Modal title="إيصال الدفعة" onClose={() => setReceipt(null)}>
          <div className="print-area">
            <div className="venue-name">{venue.name}</div>
            <p>إيصال {receipt.payment.receipt_code}</p>
            <p style={{ fontSize: '1.4rem', fontWeight: 800 }}>{money(receipt.payment.amount_minor, venue.currency)}</p>
            <img src={receipt.qr} alt="QR الإيصال" />
            <p className="muted">المتبقي بعد هذه الدفعة: {money(receipt.booking.balanceMinor, venue.currency)}</p>
          </div>
          <button className="btn no-print" style={{ marginTop: '1rem' }} onClick={() => window.print()}>طباعة</button>
        </Modal>
      )}
      {summary && (
        <Modal title="ملخص الحجز" onClose={() => setSummary(null)}>
          <div className="print-area">
            <div className="venue-name">{summary.venue.name}</div>
            <p>{summary.venue.city} · {summary.venue.phone}</p>
            <p className="code">{summary.booking.code}</p>
            <table><tbody>
              <tr><td>العميل</td><td>{summary.booking.clientName}{summary.booking.partnerName ? ` و${summary.booking.partnerName}` : ''}</td></tr>
              <tr><td>المناسبة</td><td>{summary.booking.event_type} — {summary.booking.date} · {SLOT_LABEL[summary.booking.slot]} {summary.booking.start_time}</td></tr>
              <tr><td>القاعة</td><td>{summary.booking.hallName} · {summary.booking.guests} ضيف</td></tr>
              <tr><td>الإجمالي</td><td>{money(summary.booking.total_minor, venue.currency)}</td></tr>
              <tr><td>المدفوع</td><td>{money(summary.booking.paidMinor, venue.currency)}</td></tr>
              <tr><td>المتبقي</td><td>{money(summary.booking.balanceMinor, venue.currency)}</td></tr>
            </tbody></table>
            <img src={summary.qr} alt="QR الحجز" />
            <p className="muted">امسح الرمز للتحقق من كود الحجز عند الوصول</p>
          </div>
          <button className="btn no-print" style={{ marginTop: '1rem' }} onClick={() => window.print()}>طباعة الملخص</button>
        </Modal>
      )}
    </div>
  );
}

function Clients({ venue, openBooking }: { venue: Any; openBooking: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const { data, error, loading, reload } = useLoad(`/api/clients?q=${encodeURIComponent(q)}`, [q]);
  const detail = useLoad(detailId ? `/api/clients/${detailId}` : '/api/health', [detailId]);
  const [form, setForm] = useState({ name: '', partnerName: '', phone: '', email: '', notes: '' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/clients', { method: 'POST', body: form });
      toast('أُضيف العميل'); setShowNew(false); reload();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <div>
      <div className="page-head"><h1>العملاء</h1>
        <button className="btn" onClick={() => setShowNew(true)}>+ عميل جديد</button></div>
      <div className="toolbar"><input placeholder="ابحث بالاسم أو الهاتف (بحث عربي ذكي)…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : (data?.clients ?? []).length === 0 ? <Empty text="لا عملاء بعد" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>العميل</th><th>الشريك/ة</th><th>الهاتف</th><th>الحجوزات</th><th></th></tr></thead>
            <tbody>
              {data.clients.map((c: Any) => (
                <tr key={c.id}><td>{c.name}</td><td>{c.partner_name || '—'}</td>
                  <td dir="ltr">{c.phone}</td><td>{c.bookingsCount}</td>
                  <td><button className="btn small ghost" onClick={() => setDetailId(c.id)}>عرض</button></td></tr>
              ))}
            </tbody></table></div>
        )}
      {showNew && (
        <Modal title="عميل جديد" onClose={() => setShowNew(false)}>
          <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
            <div className="form-grid">
              <Field label="الاسم"><input value={form.name} onChange={set('name')} required /></Field>
              <Field label="الشريك/ة"><input value={form.partnerName} onChange={set('partnerName')} /></Field>
              <Field label="الهاتف"><input value={form.phone} onChange={set('phone')} required dir="ltr" placeholder="0599…" /></Field>
              <Field label="البريد"><input type="email" value={form.email} onChange={set('email')} dir="ltr" /></Field>
            </div>
            <Field label="ملاحظات"><textarea value={form.notes} onChange={set('notes')} rows={2} /></Field>
            <button className="btn">إضافة العميل</button>
          </form>
        </Modal>
      )}
      {detailId && detail.data?.client && (
        <Modal title={detail.data.client.name} onClose={() => setDetailId(null)}>
          <p className="muted" dir="ltr">{detail.data.client.phone}</p>
          {detail.data.client.notes && <p>{detail.data.client.notes}</p>}
          {detail.data.bookings.length === 0 ? <Empty text="لا حجوزات لهذا العميل بعد" /> : (
            <table><tbody>
              {detail.data.bookings.map((b: Any) => (
                <tr key={b.id}><td>{b.date} · {b.event_type}<div className="muted">{b.hallName} · {b.code}</div></td>
                  <td>{money(b.total_minor, venue.currency)}</td><td><Badge status={b.status} /></td>
                  <td><button className="btn small ghost" onClick={() => openBooking(b.id)}>فتح</button></td></tr>
              ))}
            </tbody></table>
          )}
        </Modal>
      )}
    </div>
  );
}

const CATALOG_TABS: [string, string][] = [
  ['halls', '🏛️ القاعات'], ['packages', '💎 الباقات'], ['addons', '✨ الإضافات'], ['vendors', '🎻 المورّدون'],
];
function Catalog({ venue }: { venue: Any }) {
  const toast = useToast();
  const [tab, setTab] = useState('halls');
  const [editing, setEditing] = useState<Any>(null);
  const { data, error, loading, reload } = useLoad(`/api/${tab}`, [tab]);
  const rows: Any[] = data?.[tab] ?? [];
  const remove = async (item: Any) => {
    try { await api(`/api/${tab}/${item.id}`, { method: 'DELETE' }); toast('تم الإيقاف'); reload(); }
    catch (e) { errToast(toast)(e); }
  };
  const describe = (item: Any): string => {
    if (tab === 'halls') return `سعة ${item.capacity} · حد أدنى ${item.min_guests} · أساسي ${money(item.base_price_minor, venue.currency)}`;
    if (tab === 'packages') return `${money(item.price_minor, venue.currency)} · يشمل ${item.included_guests} ضيف · ${money(item.per_guest_minor, venue.currency)}/ضيف إضافي`;
    if (tab === 'addons') return `${money(item.price_minor, venue.currency)}${item.per_guest ? ' / ضيف' : ''}`;
    return `${item.category} · ${item.phone || '—'} · ${money(item.price_minor, venue.currency)}`;
  };
  return (
    <div>
      <div className="page-head"><h1>القاعات والباقات والمورّدون</h1>
        <button className="btn" onClick={() => setEditing({})}>+ جديد</button></div>
      <div className="tabs">
        {CATALOG_TABS.map(([t, label]) => (
          <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : rows.length === 0 ? <Empty text="لا عناصر بعد — أضف أول عنصر" /> : (
          <div className="grid">
            {rows.map((item) => (
              <div className="card" key={item.id} style={{ opacity: item.active ? 1 : .55 }}>
                <h3>{item.name}{!item.active && ' (موقوف)'}</h3>
                <p>{describe(item)}</p>
                {(item.description || item.includes || item.notes) &&
                  <p className="muted">{item.description}{item.includes ? ` — ${item.includes}` : ''}{item.notes}</p>}
                <div className="row-actions">
                  <button className="btn small ghost" onClick={() => setEditing(item)}>تعديل</button>
                  {Boolean(item.active) && <button className="btn small danger" onClick={() => remove(item)}>إيقاف</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      {editing && <CatalogForm tab={tab} item={editing} venue={venue}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function CatalogForm({ tab, item, venue, onClose, onSaved }:
  { tab: string; item: Any; venue: Any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const isNew = !item.id;
  const [form, setForm] = useState<Record<string, string>>({
    name: item.name ?? '', capacity: String(item.capacity ?? 200), minGuests: String(item.min_guests ?? 0),
    basePrice: String((item.base_price_minor ?? 0) / 100), price: String((item.price_minor ?? 0) / 100),
    includedGuests: String(item.included_guests ?? 100), perGuest: String((item.per_guest_minor ?? 0) / 100),
    description: item.description ?? '', includes: item.includes ?? '', category: item.category ?? '',
    phone: item.phone ?? '', email: item.email ?? '', notes: item.notes ?? '',
    perGuestFlag: item.per_guest ? '1' : '0',
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body: Any = { name: form.name, active: true };
    if (tab === 'halls') Object.assign(body, {
      capacity: Number(form.capacity), minGuests: Number(form.minGuests),
      basePriceMinor: toMinor(form.basePrice), description: form.description,
    });
    if (tab === 'packages') Object.assign(body, {
      priceMinor: toMinor(form.price), includedGuests: Number(form.includedGuests),
      perGuestMinor: toMinor(form.perGuest), description: form.description, includes: form.includes,
    });
    if (tab === 'addons') Object.assign(body, { priceMinor: toMinor(form.price), perGuest: form.perGuestFlag === '1' });
    if (tab === 'vendors') Object.assign(body, {
      category: form.category, phone: form.phone, email: form.email,
      priceMinor: toMinor(form.price), notes: form.notes,
    });
    try {
      await api(isNew ? `/api/${tab}` : `/api/${tab}/${item.id}`, { method: isNew ? 'POST' : 'PATCH', body });
      toast('تم الحفظ'); onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  const titles: Record<string, string> = { halls: 'قاعة', packages: 'باقة', addons: 'إضافة', vendors: 'مورّد' };
  return (
    <Modal title={`${isNew ? 'إضافة' : 'تعديل'} ${titles[tab]}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <Field label="الاسم"><input value={form.name} onChange={set('name')} required /></Field>
        {tab === 'halls' && <div className="form-grid">
          <Field label="السعة (طاولات عشاء)"><input type="number" min="1" value={form.capacity} onChange={set('capacity')} /></Field>
          <Field label="الحد الأدنى للضيوف"><input type="number" min="0" value={form.minGuests} onChange={set('minGuests')} /></Field>
          <Field label={`السعر الأساسي (${venue.currency})`}><input type="number" step="0.01" min="0" value={form.basePrice} onChange={set('basePrice')} /></Field>
        </div>}
        {tab === 'packages' && <div className="form-grid">
          <Field label="سعر الباقة"><input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} /></Field>
          <Field label="ضيوف مشمولون"><input type="number" min="0" value={form.includedGuests} onChange={set('includedGuests')} /></Field>
          <Field label="سعر الضيف الإضافي"><input type="number" step="0.01" min="0" value={form.perGuest} onChange={set('perGuest')} /></Field>
        </div>}
        {tab === 'addons' && <div className="form-grid">
          <Field label="السعر"><input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} /></Field>
          <Field label="طريقة الحساب">
            <select value={form.perGuestFlag} onChange={set('perGuestFlag')}>
              <option value="0">مبلغ ثابت</option><option value="1">لكل ضيف</option>
            </select></Field>
        </div>}
        {tab === 'vendors' && <div className="form-grid">
          <Field label="التصنيف"><input value={form.category} onChange={set('category')} placeholder="تصوير، دي جي، زينة…" /></Field>
          <Field label="الهاتف"><input value={form.phone} onChange={set('phone')} dir="ltr" /></Field>
          <Field label="السعر المعتاد"><input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} /></Field>
          <Field label="البريد"><input type="email" value={form.email} onChange={set('email')} dir="ltr" /></Field>
        </div>}
        {(tab === 'halls' || tab === 'packages') &&
          <Field label="الوصف"><textarea value={form.description} onChange={set('description')} rows={2} /></Field>}
        {tab === 'packages' &&
          <Field label="تشمل"><textarea value={form.includes} onChange={set('includes')} rows={2} placeholder="بوفيه، كعكة، عصائر…" /></Field>}
        {tab === 'vendors' &&
          <Field label="ملاحظات"><textarea value={form.notes} onChange={set('notes')} rows={2} /></Field>}
        <button className="btn">حفظ</button>
      </form>
    </Modal>
  );
}

function Inquiries() {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useLoad(`/api/inquiries${status ? `?status=${status}` : ''}`, [status]);
  const act = async (fn: () => Promise<Any>, msg: string) => {
    try { await fn(); toast(msg); reload(); } catch (e) { errToast(toast)(e); }
  };
  return (
    <div>
      <div className="page-head"><h1>استفسارات الصفحة العامة</h1></div>
      <div className="tabs">
        {[['', 'الكل'], ['new', 'جديد'], ['contacted', 'تم التواصل'], ['converted', 'تحوّل لعميل'], ['closed', 'مغلق']].map(([v, l]) => (
          <button key={v} className={`tab ${status === v ? 'active' : ''}`} onClick={() => setStatus(v)}>{l}</button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : (data?.inquiries ?? []).length === 0 ? <Empty text="لا استفسارات هنا بعد — شارك رابط صفحتك العامة" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الاسم</th><th>التاريخ المطلوب</th><th>القاعة</th><th>الضيوف</th><th>الرسالة</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              {data.inquiries.map((i: Any) => (
                <tr key={i.id}>
                  <td>{i.name}<div className="muted" dir="ltr">{i.phone}</div></td>
                  <td>{i.date ?? '—'}<div className="muted">{SLOT_LABEL[i.slot]}</div></td>
                  <td>{i.hall_name ?? 'أي قاعة'}</td><td>{i.guests || '—'}</td>
                  <td style={{ maxWidth: 260 }}>{i.message}</td>
                  <td><Badge status={i.status} /></td>
                  <td><div className="row-actions">
                    {i.status === 'new' && <button className="btn small ghost"
                      onClick={() => act(() => api(`/api/inquiries/${i.id}`, { method: 'PATCH', body: { status: 'contacted' } }), 'سُجّل التواصل')}>تم التواصل</button>}
                    {i.status !== 'converted' && <button className="btn small"
                      onClick={() => act(() => api(`/api/inquiries/${i.id}/convert`, { method: 'POST', body: {} }), 'تحوّل إلى عميل')}>حوّل لعميل</button>}
                    {i.status !== 'closed' && i.status !== 'converted' && <button className="btn small danger"
                      onClick={() => act(() => api(`/api/inquiries/${i.id}`, { method: 'PATCH', body: { status: 'closed' } }), 'أُغلق الاستفسار')}>إغلاق</button>}
                  </div></td>
                </tr>
              ))}
            </tbody></table></div>
        )}
    </div>
  );
}

function Reports({ venue }: { venue: Any }) {
  const toast = useToast();
  const payments = useLoad('/api/payments');
  const notifications = useLoad('/api/notifications');
  const audit = useLoad('/api/audit');
  const csv = (name: string) => downloadCsv(`/api/reports/${name}.csv`, `afrah-${name}.csv`).catch(errToast(toast));
  return (
    <div>
      <div className="page-head"><h1>التقارير والدفعات</h1></div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        {[['bookings', '📅 تقرير الحجوزات'], ['payments', '💰 تقرير الدفعات'], ['clients', '💑 تقرير العملاء'], ['inquiries', '✉️ تقرير الاستفسارات']]
          .map(([name, label]) => (
            <div className="card" key={name}><h3>{label}</h3>
              <p className="muted">CSV بترميز UTF-8 يفتح بالعربية في Excel</p>
              <button className="btn ghost" onClick={() => csv(name)}>تنزيل CSV</button></div>
          ))}
      </div>
      <div className="grid2">
        <div className="card">
          <h3>دفعات متأخرة</h3>
          {!payments.data ? <Spinner /> : payments.data.overdue.length === 0
            ? <Empty text="لا دفعات متأخرة — ممتاز" /> : (
              <table><tbody>
                {payments.data.overdue.map((i: Any) => (
                  <tr key={i.id}><td>{i.client_name}<div className="muted">{i.booking_code} · مناسبة {i.event_date}</div></td>
                    <td>{i.label}<div className="muted">استحق {i.due_date}</div></td>
                    <td>{money(i.amount_minor - i.paid_minor, venue.currency)}</td></tr>
                ))}
              </tbody></table>
            )}
          <h3 style={{ marginTop: '1.2rem' }}>أحدث الدفعات</h3>
          {!payments.data ? <Spinner /> : payments.data.payments.length === 0
            ? <Empty text="لا دفعات مسجّلة بعد" /> : (
              <table><tbody>
                {payments.data.payments.slice(0, 12).map((p: Any) => (
                  <tr key={p.id}><td>{p.client_name}<div className="muted">{p.booking_code} · {p.receipt_code}</div></td>
                    <td dir="ltr">{String(p.paid_at).slice(0, 10)}</td>
                    <td>{money(p.amount_minor, venue.currency)}</td></tr>
                ))}
              </tbody></table>
            )}
        </div>
        <div className="card">
          <h3>سجل الإشعارات (تسجيل فقط)</h3>
          <p className="muted">أفراح يسجّل الرسائل هنا ولا يرسلها — لا واتساب ولا SMS في هذه النسخة.</p>
          {!notifications.data ? <Spinner /> : notifications.data.notifications.length === 0
            ? <Empty text="لا إشعارات مسجّلة بعد" /> : (
              <table><tbody>
                {notifications.data.notifications.slice(0, 10).map((n: Any) => (
                  <tr key={n.id}><td>{n.body}<div className="muted" dir="ltr">{n.recipient} · {String(n.created_at).slice(0, 16)}</div></td>
                    <td><span className="badge muted">{n.status}</span></td></tr>
                ))}
              </tbody></table>
            )}
          <h3 style={{ marginTop: '1.2rem' }}>سجل التدقيق</h3>
          {!audit.data ? <Spinner /> : (
            <table><tbody>
              {audit.data.audit.slice(0, 10).map((a: Any) => (
                <tr key={a.id}><td dir="ltr">{a.action}</td><td className="muted">{a.detail}</td>
                  <td className="muted" dir="ltr">{String(a.created_at).slice(0, 16)}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
    </div>
  );
}

function Settings({ venue, reloadMe }: { venue: Any; reloadMe: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: venue.name, slug: venue.slug, city: venue.city, address: venue.address,
    phone: venue.phone, email: venue.email, currency: venue.currency, description: venue.description,
    weekendDays: (venue.weekendDays ?? [5, 6]).join(','), weekendPct: String(venue.weekendPct ?? 125),
    peakMonths: (venue.peakMonths ?? []).join(','), peakPct: String(venue.peakPct ?? 130),
    lowMonths: (venue.lowMonths ?? []).join(','), lowPct: String(venue.lowPct ?? 85),
    depositPct: String(venue.depositPct ?? 30),
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/venue', {
        method: 'PATCH',
        body: {
          ...form,
          weekendDays: form.weekendDays.split(',').map((x: string) => Number(x.trim())).filter((x: number) => !Number.isNaN(x)),
          peakMonths: form.peakMonths.split(',').map((x: string) => Number(x.trim())).filter((x: number) => x >= 1 && x <= 12),
          lowMonths: form.lowMonths.split(',').map((x: string) => Number(x.trim())).filter((x: number) => x >= 1 && x <= 12),
          weekendPct: Number(form.weekendPct), peakPct: Number(form.peakPct),
          lowPct: Number(form.lowPct), depositPct: Number(form.depositPct),
        },
      });
      toast('حُفظت الإعدادات'); reloadMe();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <div>
      <div className="page-head"><h1>إعدادات القاعة والتسعير</h1>
        <a className="btn ghost" href={`/venue/${venue.slug}`} target="_blank" rel="noreferrer">🌐 صفحتي العامة</a></div>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem' }}>
        <div className="form-grid">
          <Field label="اسم القاعة"><input value={form.name} onChange={set('name')} required /></Field>
          <Field label="رابط الصفحة العامة"><input value={form.slug} onChange={set('slug')} required dir="ltr" /></Field>
          <Field label="المدينة"><input value={form.city} onChange={set('city')} /></Field>
          <Field label="العنوان"><input value={form.address} onChange={set('address')} /></Field>
          <Field label="الهاتف"><input value={form.phone} onChange={set('phone')} dir="ltr" /></Field>
          <Field label="البريد"><input type="email" value={form.email} onChange={set('email')} dir="ltr" /></Field>
          <Field label="العملة">
            <select value={form.currency} onChange={set('currency')}>
              <option value="ILS">شيكل ₪</option><option value="JOD">دينار د.أ</option><option value="EGP">جنيه ج.م</option>
            </select></Field>
        </div>
        <Field label="وصف الصفحة العامة"><textarea value={form.description} onChange={set('description')} rows={2} /></Field>
        <h3>سياسة التسعير</h3>
        <p className="muted">المعاملات تُطبَّق على سعر القاعة والباقة فقط، وتتراكب: نهاية أسبوع في موسم الذروة = المعاملان معًا.
          أيام الأسبوع: ٠ الأحد … ٥ الجمعة، ٦ السبت. الأشهر ١–١٢ مفصولة بفواصل.</p>
        <div className="form-grid">
          <Field label="أيام نهاية الأسبوع"><input value={form.weekendDays} onChange={set('weekendDays')} dir="ltr" placeholder="5,6" /></Field>
          <Field label="معامل نهاية الأسبوع ٪"><input type="number" min="10" max="300" value={form.weekendPct} onChange={set('weekendPct')} /></Field>
          <Field label="أشهر موسم الذروة"><input value={form.peakMonths} onChange={set('peakMonths')} dir="ltr" placeholder="6,7,8,9" /></Field>
          <Field label="معامل الذروة ٪"><input type="number" min="10" max="300" value={form.peakPct} onChange={set('peakPct')} /></Field>
          <Field label="أشهر الموسم الهادئ"><input value={form.lowMonths} onChange={set('lowMonths')} dir="ltr" placeholder="1,2" /></Field>
          <Field label="معامل الموسم الهادئ ٪"><input type="number" min="10" max="300" value={form.lowPct} onChange={set('lowPct')} /></Field>
          <Field label="نسبة العربون ٪"><input type="number" min="0" max="100" value={form.depositPct} onChange={set('depositPct')} /></Field>
        </div>
        <p className="muted">سياسة الاسترداد عند الإلغاء ثابتة في هذه النسخة: ٩٠+ يوم قبل المناسبة ١٠٠٪ مما دُفع · ٦٠+ ٧٥٪ · ٣٠+ ٥٠٪ · ١٤+ ٢٥٪ · أقل من ١٤ يومًا ٠٪.</p>
        <button className="btn">حفظ الإعدادات</button>
      </form>
    </div>
  );
}
