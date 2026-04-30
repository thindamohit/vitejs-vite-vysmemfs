import { useState, useEffect, useMemo } from "react";

// ─────────────────────────────────────────────────────────────────────────
// Themes
// ─────────────────────────────────────────────────────────────────────────
const THEMES = {
  light: {
    bg: "#F1ECDF", bgWarm: "#EAE3D2", ink: "#1C1B17", inkSoft: "#5A574E",
    inkFaint: "#8B8775", rule: "#D9D2C2", accent: "#7A2E1A", slip: "#C68A2E",
    chipBg: "#E3DCC8", chipBgActive: "#1C1B17", chipInkActive: "#F1ECDF",
    gridEmpty: "#E3DCC8", gridPast: "#C9A88A", gridActive: "#7A2E1A",
    gridSlip: "#C68A2E", gridToday: "#1C1B17",
    grainOpacity: 0.3, grainBlend: "multiply",
  },
  dark: {
    bg: "#14120D", bgWarm: "#1C1A14", ink: "#ECE5D2", inkSoft: "#9F9A8A",
    inkFaint: "#6B6757", rule: "#2A2720", accent: "#E0997B", slip: "#E0B25A",
    chipBg: "#221F18", chipBgActive: "#ECE5D2", chipInkActive: "#14120D",
    gridEmpty: "#221F18", gridPast: "#5C4538", gridActive: "#E0997B",
    gridSlip: "#E0B25A", gridToday: "#ECE5D2",
    grainOpacity: 0.18, grainBlend: "screen",
  },
};

// ─── localStorage wrapper (replaces window.storage) ────────────────────────
const storage = {
  get: (key) => {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? { value: v } : null;
    } catch { return null; }
  },
  set: (key, value) => {
    try { localStorage.setItem(key, value); } catch (e) { console.error(e); }
  },
};

// ─── Date utilities ────────────────────────────────────────────────────────
const DAY_MS = 86400000;
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();

const getStreak = (startISO, now) => {
  const start = new Date(startISO);
  const diff = now - start;
  if (diff < 0) return { totalDays: 0, years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  const totalSeconds = Math.floor(diff / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  const totalDays = Math.floor(totalHours / 24);
  let years = now.getFullYear() - start.getFullYear();
  let months = now.getMonth() - start.getMonth();
  let days = now.getDate() - start.getDate();
  const startSec = start.getHours() * 3600 + start.getMinutes() * 60 + start.getSeconds();
  const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  if (nowSec < startSec) days -= 1;
  if (days < 0) {
    months -= 1;
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  }
  if (months < 0) { years -= 1; months += 12; }
  return {
    totalDays, years: Math.max(0, years), months: Math.max(0, months), days: Math.max(0, days),
    hours: totalHours % 24, minutes: totalMinutes % 60, seconds: totalSeconds % 60,
  };
};

const getLatestSlipMs = (breaks) => {
  if (!breaks || breaks.length === 0) return null;
  return Math.max(...breaks.map(b => new Date(b).getTime()));
};

const getCleanRun = (startDate, breaks, now) => {
  const startMs = new Date(startDate).getTime();
  const latestSlip = getLatestSlipMs(breaks);
  let effectiveStartMs = startMs;
  if (latestSlip !== null && latestSlip >= startMs) {
    effectiveStartMs = startOfDay(new Date(latestSlip)).getTime() + DAY_MS;
  }
  if (effectiveStartMs > now.getTime()) {
    return { totalDays: 0, years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 0, started: false };
  }
  return { ...getStreak(new Date(effectiveStartMs).toISOString(), now), started: true };
};

const getLongestRun = (startDate, breaks, now, fallbackBest = 0) => {
  const startMs = new Date(startDate).getTime();
  const sorted = (breaks || []).map(b => new Date(b).getTime()).sort((a, b) => a - b);
  let max = 0;
  let runStartMs = startMs;
  for (const slipMs of sorted) {
    if (slipMs < runStartMs) continue;
    const runEndMs = startOfDay(new Date(slipMs)).getTime();
    if (runEndMs >= runStartMs) {
      const stretch = getStreak(new Date(runStartMs).toISOString(), new Date(runEndMs)).totalDays;
      if (stretch > max) max = stretch;
    }
    runStartMs = startOfDay(new Date(slipMs)).getTime() + DAY_MS;
  }
  if (runStartMs <= now.getTime()) {
    const finalRun = getStreak(new Date(runStartMs).toISOString(), now).totalDays;
    if (finalRun > max) max = finalRun;
  }
  return Math.max(max, fallbackBest);
};

// ─── Component ─────────────────────────────────────────────────────────────
export default function App() {
  const [habits, setHabits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newHabit, setNewHabit] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [now, setNow] = useState(new Date());
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [theme, setTheme] = useState("light");
  const [view, setView] = useState("list");
  const [filterCategory, setFilterCategory] = useState(null);
  const [hydrated, setHydrated] = useState(false);
  const [flashSlipId, setFlashSlipId] = useState(null);

  const t = THEMES[theme];

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const r = storage.get("habits-data");
      if (r?.value) {
        const parsed = JSON.parse(r.value);
        if (Array.isArray(parsed)) {
          setHabits(parsed.map(h => ({ category: "", bestDays: 0, history: [], breaks: [], ...h })));
        }
      }
    } catch {}
    try {
      const r = storage.get("ui-theme");
      if (r?.value === "dark" || r?.value === "light") setTheme(r.value);
    } catch {}
    try {
      const r = storage.get("ui-view");
      if (r?.value === "list" || r?.value === "calendar") setView(r.value);
    } catch {}
    setLoading(false);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    storage.set("habits-data", JSON.stringify(habits));
  }, [habits, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    storage.set("ui-theme", theme);
  }, [theme, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    storage.set("ui-view", view);
  }, [view, hydrated]);

  const allCategories = useMemo(() => {
    const set = new Set();
    habits.forEach(h => { if (h.category) set.add(h.category); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [habits]);

  const filteredHabits = useMemo(() => {
    if (!filterCategory) return habits;
    if (filterCategory === "__uncategorized__") return habits.filter(h => !h.category);
    return habits.filter(h => h.category === filterCategory);
  }, [habits, filterCategory]);

  const addHabit = () => {
    const name = newHabit.trim();
    if (!name) return;
    const habit = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, category: newCategory.trim(),
      startDate: new Date().toISOString(),
      breaks: [], bestDays: 0, history: [],
    };
    setHabits([habit, ...habits]);
    setNewHabit(""); setNewCategory("");
  };

  const toggleSlip = (id, date) => {
    setHabits(habits.map(h => {
      if (h.id !== id) return h;
      const dayMs = startOfDay(date).getTime();
      const startDayMs = startOfDay(h.startDate).getTime();
      const todayDayMs = startOfDay(now).getTime();
      if (dayMs < startDayMs || dayMs > todayDayMs) return h;
      const breaks = h.breaks || [];
      const existingIdx = breaks.findIndex(b => sameDay(b, date));
      if (existingIdx >= 0) return { ...h, breaks: breaks.filter((_, i) => i !== existingIdx) };
      return { ...h, breaks: [...breaks, new Date(date).toISOString()] };
    }));
    setFlashSlipId(id);
    setTimeout(() => setFlashSlipId(curr => (curr === id ? null : curr)), 600);
  };

  const markSlipToday = (id) => toggleSlip(id, new Date());

  const removeHabit = (id) => {
    setHabits(habits.filter(h => h.id !== id));
    setConfirmDelete(null);
  };

  const slippedToday = (habit) => (habit.breaks || []).some(b => sameDay(b, now));

  const getDayStatus = (habit, date) => {
    if ((habit.breaks || []).some(b => sameDay(b, date))) return "slip";
    const day = startOfDay(date).getTime();
    const startDay = startOfDay(habit.startDate).getTime();
    const todayDay = startOfDay(now).getTime();
    if (day >= startDay && day <= todayDay) return "active";
    if (habit.history?.some(h => {
      const hs = startOfDay(h.start).getTime();
      const he = startOfDay(h.end).getTime();
      return day >= hs && day <= he;
    })) return "past";
    return "none";
  };

  const calendarDays = useMemo(() => {
    const days = [];
    const today = startOfDay(now);
    for (let i = 364; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      days.push(d);
    }
    return days;
  }, [now.toDateString()]);

  const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const todayLong = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <div className="min-h-screen w-full" style={{ background: t.bg, color: t.ink, transition: "background 0.5s ease, color 0.5s ease" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..700&family=Geist:wght@300..600&family=Geist+Mono:wght@300..500&display=swap');
        .ft-display { font-family: 'Fraunces', 'Georgia', serif; font-optical-sizing: auto; }
        .ft-body { font-family: 'Geist', system-ui, -apple-system, sans-serif; }
        .ft-mono { font-family: 'Geist Mono', ui-monospace, monospace; }
        .tnum { font-variant-numeric: tabular-nums; }
        .smcp { letter-spacing: 0.16em; text-transform: uppercase; }
        .grain {
          background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.22 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
        }
        .fade-in { animation: fade .55s cubic-bezier(.2,.7,.2,1) both; }
        @keyframes fade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .digit-cap { font-variation-settings: 'opsz' 144; }
        .ctrl-row { transition: opacity .25s ease; }
        @media (hover: hover) {
          .ctrl-row { opacity: 0; }
          .habit-card:hover .ctrl-row, .habit-card:focus-within .ctrl-row { opacity: 1; }
        }
        input::placeholder { color: ${t.inkFaint}; opacity: 1; }
        .cal-grid {
          display: grid; grid-template-rows: repeat(7, 1fr);
          grid-auto-flow: column; grid-auto-columns: 1fr;
          gap: 2px; width: 100%;
        }
        .cal-cell {
          aspect-ratio: 1; border-radius: 1.5px;
          transition: transform 0.15s ease, box-shadow 0.15s ease;
          cursor: pointer; border: none; padding: 0;
        }
        .cal-cell:hover { transform: scale(1.5); box-shadow: 0 0 0 1px ${t.ink}33; z-index: 1; position: relative; }
        .cal-cell:focus-visible { outline: 1.5px solid ${t.ink}; outline-offset: 1px; }
        .scroll-x { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .scroll-x::-webkit-scrollbar { height: 6px; }
        .scroll-x::-webkit-scrollbar-thumb { background: ${t.rule}; border-radius: 3px; }
        @keyframes flash { 0%, 100% { background: ${t.bg}; } 50% { background: ${t.bgWarm}; } }
        .flash { animation: flash 0.6s ease; }
      `}</style>

      <div className="grain fixed inset-0 pointer-events-none" style={{ opacity: t.grainOpacity, mixBlendMode: t.grainBlend }} />

      <div className="relative max-w-5xl mx-auto px-6 sm:px-10 py-10 sm:py-14 ft-body">

        <header className="flex flex-wrap items-baseline justify-between gap-4 pb-5 mb-12" style={{ borderBottom: `1px solid ${t.rule}` }}>
          <div className="flex items-baseline gap-3">
            <span className="ft-display italic text-2xl sm:text-3xl" style={{ fontWeight: 400 }}>Continuum</span>
            <span className="text-xs smcp hidden sm:inline" style={{ color: t.inkFaint }}>a private ledger of practice</span>
          </div>
          <div className="flex items-center gap-5">
            <span className="text-xs smcp hidden md:inline" style={{ color: t.inkFaint }}>{todayLong}</span>
            <ThemeToggle theme={theme} onChange={setTheme} t={t} />
          </div>
        </header>

        <section className="mb-14">
          <h1 className="ft-display tracking-tight" style={{ fontWeight: 350, fontSize: "clamp(2.5rem, 6vw, 5.25rem)", lineHeight: 0.96 }}>
            The slow, steady<br />
            <em style={{ fontWeight: 300 }}>compounding</em> of days.
          </h1>
          <p className="mt-6 max-w-xl leading-relaxed" style={{ color: t.inkSoft, fontSize: "1.0625rem" }}>
            Track every habit you're building. The clock starts the moment you write it down and runs without rest. When you slip, mark the day — the practice continues, a second clock begins.
          </p>
        </section>

        <section className="mb-12">
          <label className="block text-xs smcp mb-3" style={{ color: t.inkFaint }}>Begin a new practice</label>
          <div className="flex items-end gap-4 pb-3" style={{ borderBottom: `2px solid ${t.ink}` }}>
            <input
              value={newHabit}
              onChange={(e) => setNewHabit(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addHabit()}
              placeholder="No phone before noon"
              maxLength={120}
              className="flex-1 bg-transparent ft-display"
              style={{ fontWeight: 350, fontSize: "clamp(1.5rem, 3.5vw, 2rem)", border: "none", outline: "none", color: t.ink, minWidth: 0 }}
            />
            <button
              onClick={addHabit}
              disabled={!newHabit.trim()}
              className="text-xs smcp pb-1"
              style={{
                color: newHabit.trim() ? t.ink : t.inkFaint,
                opacity: newHabit.trim() ? 1 : 0.5,
                cursor: newHabit.trim() ? "pointer" : "default",
                background: "transparent", border: "none", padding: 0, whiteSpace: "nowrap",
              }}
            >
              Start the clock →
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <label className="text-xs smcp" style={{ color: t.inkFaint }}>Category</label>
            <input
              list="category-suggestions"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addHabit()}
              placeholder="optional · e.g. Health, Mind, Family"
              className="ft-body bg-transparent"
              style={{
                fontSize: "0.875rem", color: t.ink, border: "none", outline: "none",
                borderBottom: `1px solid ${t.rule}`, padding: "2px 4px", flex: "1 1 200px", minWidth: 0,
              }}
            />
            <datalist id="category-suggestions">
              {allCategories.map(c => <option key={c} value={c} />)}
            </datalist>
          </div>
        </section>

        {habits.length > 0 && (
          <section className="mb-8 flex flex-wrap items-center gap-3 sm:gap-5">
            <ViewToggle view={view} onChange={setView} t={t} />
            {(allCategories.length > 0 || habits.some(h => !h.category)) && (
              <>
                <span style={{ color: t.rule }}>·</span>
                <div className="flex flex-wrap gap-2">
                  <Chip label="All" active={!filterCategory} onClick={() => setFilterCategory(null)} t={t} />
                  {allCategories.map(c => (
                    <Chip key={c} label={c} active={filterCategory === c}
                      onClick={() => setFilterCategory(filterCategory === c ? null : c)} t={t} />
                  ))}
                  {habits.some(h => !h.category) && allCategories.length > 0 && (
                    <Chip label="Uncategorised" active={filterCategory === "__uncategorized__"}
                      onClick={() => setFilterCategory(filterCategory === "__uncategorized__" ? null : "__uncategorized__")} t={t} />
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {loading ? (
          <div className="text-sm" style={{ color: t.inkFaint }}>Loading…</div>
        ) : habits.length === 0 ? (
          <div className="py-20 px-8 text-center fade-in" style={{ border: `1px dashed ${t.rule}` }}>
            <div className="ft-display italic text-2xl sm:text-3xl" style={{ color: t.inkSoft, fontWeight: 350 }}>Nothing in motion yet.</div>
            <div className="text-sm mt-3" style={{ color: t.inkFaint }}>Your first streak begins the second you write it down.</div>
          </div>
        ) : filteredHabits.length === 0 ? (
          <div className="text-sm py-12 text-center" style={{ color: t.inkFaint }}>Nothing in this category.</div>
        ) : view === "list" ? (
          <ListView habits={filteredHabits} now={now} t={t}
            confirmDelete={confirmDelete} setConfirmDelete={setConfirmDelete}
            removeHabit={removeHabit} markSlipToday={markSlipToday}
            slippedToday={slippedToday} fmtDate={fmtDate} flashSlipId={flashSlipId} />
        ) : (
          <CalendarView habits={filteredHabits} now={now} t={t}
            calendarDays={calendarDays} getDayStatus={getDayStatus}
            confirmDelete={confirmDelete} setConfirmDelete={setConfirmDelete}
            removeHabit={removeHabit} markSlipToday={markSlipToday}
            slippedToday={slippedToday} toggleSlip={toggleSlip} flashSlipId={flashSlipId} />
        )}

        <footer className="mt-16 pt-6 flex items-center justify-between text-xs smcp gap-4 flex-wrap" style={{ borderTop: `1px solid ${t.rule}`, color: t.inkFaint }}>
          <span>
            {habits.length === 0
              ? "Awaiting your first practice"
              : `${habits.length} ${habits.length === 1 ? "practice" : "practices"} in motion · saved on this device`}
          </span>
          <span className="ft-display italic" style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>est. today</span>
        </footer>
      </div>
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────

function ThemeToggle({ theme, onChange, t }) {
  const isDark = theme === "dark";
  return (
    <button
      onClick={() => onChange(isDark ? "light" : "dark")}
      aria-label="Toggle theme"
      style={{
        background: "transparent", border: `1px solid ${t.rule}`, borderRadius: 999,
        padding: "6px 8px", cursor: "pointer", display: "inline-flex", alignItems: "center",
        transition: "all 0.3s ease",
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" style={{ display: "block" }}>
        {isDark ? (
          <path d="M11.5 8.5 A4 4 0 1 1 7.5 4.5 A3.2 3.2 0 0 0 11.5 8.5 Z" fill={t.ink} />
        ) : (
          <>
            <circle cx="8" cy="8" r="3" fill={t.ink} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map(a => {
              const rad = (a * Math.PI) / 180;
              const x1 = 8 + Math.cos(rad) * 5;
              const y1 = 8 + Math.sin(rad) * 5;
              const x2 = 8 + Math.cos(rad) * 6.5;
              const y2 = 8 + Math.sin(rad) * 6.5;
              return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.ink} strokeWidth="1.2" strokeLinecap="round" />;
            })}
          </>
        )}
      </svg>
    </button>
  );
}

function ViewToggle({ view, onChange, t }) {
  const Btn = ({ value, label }) => {
    const active = view === value;
    return (
      <button onClick={() => onChange(value)} className="text-xs smcp"
        style={{
          background: "transparent", border: "none", padding: "4px 0", cursor: "pointer",
          color: active ? t.ink : t.inkFaint,
          borderBottom: active ? `1px solid ${t.ink}` : "1px solid transparent",
          transition: "color 0.2s ease, border-color 0.2s ease",
        }}>{label}</button>
    );
  };
  return (
    <div className="flex items-center gap-4">
      <span className="text-xs smcp" style={{ color: t.inkFaint }}>View</span>
      <Btn value="list" label="List" />
      <Btn value="calendar" label="Calendar" />
    </div>
  );
}

function Chip({ label, active, onClick, t }) {
  return (
    <button onClick={onClick} className="text-xs"
      style={{
        background: active ? t.chipBgActive : t.chipBg,
        color: active ? t.chipInkActive : t.inkSoft,
        border: "none", padding: "5px 12px", borderRadius: 999, cursor: "pointer",
        letterSpacing: "0.04em", transition: "all 0.2s ease",
        fontWeight: active ? 500 : 400,
      }}>{label}</button>
  );
}

function Controls({ habit, t, confirmDelete, setConfirmDelete, removeHabit, markSlipToday, slippedToday }) {
  const isDeleting = confirmDelete === habit.id;
  const didSlipToday = slippedToday(habit);
  const baseBtn = { color: t.inkSoft, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit" };
  return (
    <div className="ctrl-row pt-4 flex items-center gap-5 text-xs smcp" style={{ borderTop: `1px solid ${t.rule}` }}>
      {!isDeleting && (
        <>
          <button onClick={() => markSlipToday(habit.id)} style={{ ...baseBtn, color: didSlipToday ? t.slip : t.inkSoft }}
            title={didSlipToday ? "Tap to undo today's slip" : "Mark today as a slip — overall streak continues"}>
            {didSlipToday ? "Slipped today · undo" : "Mark slip"}
          </button>
          <button onClick={() => setConfirmDelete(habit.id)} style={{ ...baseBtn, marginLeft: "auto" }}>Remove</button>
        </>
      )}
      {isDeleting && (
        <>
          <span style={{ color: t.inkSoft }}>Remove this habit entirely?</span>
          <button onClick={() => removeHabit(habit.id)} style={{ ...baseBtn, color: t.accent, fontWeight: 500 }}>Yes</button>
          <button onClick={() => setConfirmDelete(null)} style={{ ...baseBtn, color: t.inkFaint, marginLeft: "auto" }}>Cancel</button>
        </>
      )}
    </div>
  );
}

function ListView({ habits, now, t, fmtDate, flashSlipId, ...controlProps }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2" style={{ background: t.rule, gap: 1, listStyle: "none", padding: 0, margin: 0 }}>
      {habits.map((habit, i) => {
        const overall = getStreak(habit.startDate, now);
        const clean = getCleanRun(habit.startDate, habit.breaks, now);
        const longest = getLongestRun(habit.startDate, habit.breaks, now, habit.bestDays || 0);
        const slipCount = (habit.breaks || []).length;
        return (
          <li key={habit.id} className={`habit-card relative fade-in ${flashSlipId === habit.id ? "flash" : ""}`}
            style={{ background: t.bg, padding: "2rem 1.75rem 1.75rem", animationDelay: `${Math.min(i * 60, 600)}ms` }}>
            <div className="flex items-start justify-between gap-4">
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 className="ft-display leading-tight" style={{ fontWeight: 400, fontSize: "1.5rem" }}>{habit.name}</h3>
                {habit.category && (
                  <span className="smcp inline-block mt-2"
                    style={{ color: t.accent, background: t.bgWarm, padding: "2px 8px", borderRadius: 999, fontSize: "0.65rem" }}>
                    {habit.category}
                  </span>
                )}
              </div>
              <span className="smcp whitespace-nowrap mt-2" style={{ color: t.inkFaint, fontSize: "0.625rem" }}>
                since {fmtDate(habit.startDate)}
              </span>
            </div>

            <div className="mt-7">
              <div className="flex items-baseline gap-3">
                <span className="ft-display tnum digit-cap"
                  style={{ fontWeight: 350, fontSize: "clamp(4rem, 9vw, 6rem)", lineHeight: 0.9, letterSpacing: "-0.02em" }}>
                  {overall.totalDays}
                </span>
                <span className="text-xs smcp pb-2" style={{ color: t.inkFaint }}>
                  {overall.totalDays === 1 ? "day" : "days"} overall
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-5 ft-mono tnum text-sm" style={{ color: t.inkSoft }}>
                <span>{overall.years}<span style={{ opacity: 0.5, marginLeft: 2 }}>y</span></span>
                <span>{overall.months}<span style={{ opacity: 0.5, marginLeft: 2 }}>m</span></span>
                <span>{overall.days}<span style={{ opacity: 0.5, marginLeft: 2 }}>d</span></span>
                <span style={{ marginLeft: "auto" }}>
                  {String(overall.hours).padStart(2, "0")}:{String(overall.minutes).padStart(2, "0")}:{String(overall.seconds).padStart(2, "0")}
                </span>
              </div>
            </div>

            <div className="mt-5 pt-4" style={{ borderTop: `1px dashed ${t.rule}` }}>
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <span className="ft-display tnum"
                    style={{ fontWeight: 400, fontSize: "1.875rem", lineHeight: 1, color: clean.started && clean.totalDays === 0 ? t.slip : t.ink }}>
                    {clean.totalDays}
                  </span>
                  <span className="text-xs smcp" style={{ color: t.inkFaint }}>
                    {clean.totalDays === 1 ? "day clean" : "days clean"}
                  </span>
                </div>
                <span className="ft-mono tnum text-xs" style={{ color: t.inkSoft }}>
                  {String(clean.hours).padStart(2, "0")}:{String(clean.minutes).padStart(2, "0")}:{String(clean.seconds).padStart(2, "0")}
                </span>
              </div>
              <div className="mt-2 smcp" style={{ color: t.inkFaint, fontSize: "0.65rem" }}>
                {longest > 0 && (<>Longest run · <span style={{ color: t.accent }}>{longest} {longest === 1 ? "day" : "days"}</span></>)}
                {longest > 0 && slipCount > 0 && <span> · </span>}
                {slipCount > 0 && (<span>{slipCount} {slipCount === 1 ? "slip" : "slips"}</span>)}
              </div>
            </div>

            <div className="mt-6"><Controls habit={habit} t={t} {...controlProps} /></div>
          </li>
        );
      })}
    </ul>
  );
}

function CalendarView({ habits, now, t, calendarDays, getDayStatus, toggleSlip, flashSlipId, ...controlProps }) {
  const monthLabels = useMemo(() => {
    const labels = [];
    let lastMonth = -1;
    calendarDays.forEach((d, i) => {
      if (d.getMonth() !== lastMonth && d.getDate() <= 7) {
        labels.push({ index: i, label: d.toLocaleString("en-US", { month: "short" }) });
        lastMonth = d.getMonth();
      }
    });
    return labels;
  }, [calendarDays]);

  return (
    <div style={{ background: t.rule, display: "flex", flexDirection: "column", gap: 1 }}>
      {habits.map((habit, i) => {
        const overall = getStreak(habit.startDate, now);
        const clean = getCleanRun(habit.startDate, habit.breaks, now);
        const longest = getLongestRun(habit.startDate, habit.breaks, now, habit.bestDays || 0);
        const slipCount = (habit.breaks || []).length;
        return (
          <div key={habit.id} className={`habit-card fade-in ${flashSlipId === habit.id ? "flash" : ""}`}
            style={{ background: t.bg, padding: "1.75rem", animationDelay: `${Math.min(i * 50, 500)}ms` }}>
            <div className="flex items-start justify-between gap-6 flex-wrap">
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <h3 className="ft-display leading-tight" style={{ fontWeight: 400, fontSize: "1.375rem" }}>{habit.name}</h3>
                {habit.category && (
                  <span className="smcp inline-block mt-2"
                    style={{ color: t.accent, background: t.bgWarm, padding: "2px 8px", borderRadius: 999, fontSize: "0.625rem" }}>
                    {habit.category}
                  </span>
                )}
                <div className="mt-3 flex items-baseline gap-3">
                  <span className="ft-display tnum digit-cap"
                    style={{ fontWeight: 350, fontSize: "2.75rem", lineHeight: 0.95, letterSpacing: "-0.02em" }}>
                    {overall.totalDays}
                  </span>
                  <span className="text-xs smcp" style={{ color: t.inkFaint }}>
                    overall · {overall.years}y {overall.months}m {overall.days}d
                  </span>
                </div>
                <div className="mt-2 ft-mono tnum text-xs" style={{ color: t.inkSoft }}>
                  <span style={{ color: t.inkFaint }}>clean </span>
                  {clean.totalDays}d {String(clean.hours).padStart(2, "0")}:{String(clean.minutes).padStart(2, "0")}:{String(clean.seconds).padStart(2, "0")}
                </div>
                <div className="mt-2 smcp" style={{ color: t.inkFaint, fontSize: "0.625rem" }}>
                  {longest > 0 && <>Longest · <span style={{ color: t.accent }}>{longest}d</span></>}
                  {longest > 0 && slipCount > 0 && <span> · </span>}
                  {slipCount > 0 && <span>{slipCount} {slipCount === 1 ? "slip" : "slips"}</span>}
                </div>
              </div>

              <div style={{ flex: "2 1 360px", minWidth: 0 }}>
                <div className="scroll-x">
                  <div style={{ minWidth: 480 }}>
                    <div className="ft-mono"
                      style={{ display: "grid", gridTemplateColumns: "repeat(53, 1fr)", fontSize: "0.625rem", color: t.inkFaint, marginBottom: 4, height: 14 }}>
                      {monthLabels.map(m => (
                        <span key={m.index}
                          style={{ gridColumn: `${Math.floor(m.index / 7) + 1} / span 4`, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                          {m.label}
                        </span>
                      ))}
                    </div>
                    <div className="cal-grid">
                      {calendarDays.map((d, idx) => {
                        const status = getDayStatus(habit, d);
                        const isToday = sameDay(d, now);
                        const startDayMs = startOfDay(habit.startDate).getTime();
                        const todayDayMs = startOfDay(now).getTime();
                        const dMs = startOfDay(d).getTime();
                        const isClickable = dMs >= startDayMs && dMs <= todayDayMs;
                        let bg = t.gridEmpty;
                        if (status === "slip") bg = t.gridSlip;
                        else if (status === "active") bg = t.gridActive;
                        else if (status === "past") bg = t.gridPast;
                        return (
                          <button key={idx} type="button" className="cal-cell"
                            disabled={!isClickable}
                            onClick={() => isClickable && toggleSlip(habit.id, d)}
                            title={`${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}${isClickable ? ` · click to ${status === "slip" ? "undo slip" : "mark slip"}` : ""}`}
                            style={{
                              background: bg, gridRow: d.getDay() + 1,
                              outline: isToday ? `1.5px solid ${t.gridToday}` : "none", outlineOffset: -1,
                              cursor: isClickable ? "pointer" : "default",
                              opacity: isClickable ? 1 : 0.85,
                            }} />
                        );
                      })}
                    </div>
                    <div className="ft-mono mt-3 flex items-center gap-3 flex-wrap"
                      style={{ fontSize: "0.625rem", color: t.inkFaint, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                      <LegendDot color={t.gridEmpty} label="none" />
                      <LegendDot color={t.gridActive} label="active" />
                      <LegendDot color={t.gridSlip} label="slip" />
                      {habits.some(h => h.history?.length > 0) && <LegendDot color={t.gridPast} label="past" />}
                      <span style={{ color: t.inkFaint, marginLeft: "auto", textTransform: "none", letterSpacing: 0, fontStyle: "italic" }}>
                        tap any day to toggle a slip
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5"><Controls habit={habit} t={t} {...controlProps} /></div>
          </div>
        );
      })}
    </div>
  );
}

function LegendDot({ color, label }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span style={{ width: 9, height: 9, background: color, borderRadius: 1.5 }} /> {label}
    </span>
  );
}

