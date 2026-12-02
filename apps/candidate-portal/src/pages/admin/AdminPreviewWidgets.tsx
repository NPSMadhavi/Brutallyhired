import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Briefcase, Clock, Search, Users, X } from "@/components/ui/icons";

export function CountUp({ value, ms = 800 }: { value: number; ms?: number }) {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = performance.now();
    const from = prevRef.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);

  return <>{display}</>;
}

export function Sparkline({
  data,
  color = "rgb(var(--brand))",
}: {
  data: number[];
  color?: string;
}) {
  const safeData = data.length >= 2 ? data : [0, ...(data.length ? data : [0])];
  const max = Math.max(1, ...safeData);
  const w = 96;
  const h = 30;
  const pts = safeData
    .map((v, idx) => `${(idx / Math.max(1, safeData.length - 1)) * w},${h - 3 - (v / max) * (h - 6)}`)
    .join(" ");

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <defs>
        <linearGradient id="bh-spark-grad" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill="url(#bh-spark-grad)" />
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          strokeDasharray: 300,
          strokeDashoffset: 300,
          animation: "dash 1.4s var(--ease) .3s forwards",
        }}
      />
    </svg>
  );
}

export interface CommandNotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  tone: "info" | "success" | "warn" | "danger";
  targetTab: "candidates" | "interviews" | "offers";
  appId?: string;
}

export function AdminCommandHeader({
  applications,
  jobs,
  notifications,
  unreadCount,
  readIds,
  onMarkAllRead,
  onSelectNotification,
  onSelectCandidate,
  onSelectJob,
}: {
  applications: Array<{ id: string; candidateName?: string; email: string; jobTitle: string; stage: string }>;
  jobs: Array<{ id: string; title: string; department?: string; status: string }>;
  notifications: CommandNotificationItem[];
  unreadCount: number;
  readIds: string[];
  onMarkAllRead: () => void;
  onSelectNotification: (item: CommandNotificationItem) => void;
  onSelectCandidate: (appId: string) => void;
  onSelectJob: () => void;
}) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const candMatches = applications
      .filter((a) => `${a.candidateName || ""} ${a.email} ${a.jobTitle}`.toLowerCase().includes(q))
      .slice(0, 6)
      .map((a) => ({
        key: `app-${a.id}`,
        title: a.candidateName || a.email,
        sub: `${a.jobTitle} · ${a.stage}`,
        kind: "candidate" as const,
        appId: a.id,
      }));
    const jobMatches = jobs
      .filter((j) => `${j.title} ${j.department || ""}`.toLowerCase().includes(q))
      .slice(0, 3)
      .map((j) => ({
        key: `job-${j.id}`,
        title: j.title,
        sub: `${j.department || "General"} · ${j.status}`,
        kind: "job" as const,
      }));
    return [...candMatches, ...jobMatches];
  }, [query, applications, jobs]);

  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const nowLabel = useMemo(() => {
    return new Intl.DateTimeFormat("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(now);
  }, [now]);

  return (
    <div className="sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 -mt-4 sm:-mt-6 lg:-mt-8 mb-4 sm:mb-6 flex items-center gap-2 sm:gap-3 border-b border-line bg-[#F5F7F6]/85 px-4 sm:px-6 lg:px-8 py-2.5 backdrop-blur">
      <div className="relative flex-1 min-w-0 max-w-[440px]">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
          onBlur={() => window.setTimeout(() => setSearchOpen(false), 160)}
          placeholder="Search candidates, emails or jobs..."
          className="min-h-[38px] w-full rounded-xl border border-line bg-white pl-9 pr-14 text-xs font-medium text-ink shadow-card transition-shadow focus:border-brand/40 focus:outline-none"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
          Ctrl K
        </kbd>

        {searchOpen && query.trim() && (
          <div className="rise absolute left-0 right-0 top-[calc(100%+6px)] overflow-hidden rounded-xl border border-line bg-white shadow-xl z-40">
            {matches.length === 0 ? (
              <p className="px-4 py-3 text-xs text-ink-muted">No matching candidates or jobs</p>
            ) : (
              matches.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onMouseDown={() => {
                    if (m.kind === "candidate") {
                      onSelectCandidate(m.appId);
                    } else {
                      onSelectJob();
                    }
                    setQuery("");
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#F3F7F5] transition-colors cursor-pointer"
                >
                  <span className="text-ink-muted">
                    {m.kind === "candidate" ? <Users size={15} /> : <Briefcase size={15} />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <strong className="block text-xs font-bold text-ink truncate">{m.title}</strong>
                    <span className="block text-[11px] text-ink-muted truncate">{m.sub}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-2 md:flex">
          <Clock size={13} className="text-brand" />
          {nowLabel}
        </span>

        <div className="relative">
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-line bg-white text-ink transition-transform hover:-translate-y-px cursor-pointer"
          >
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className="live-dot absolute right-2 top-2 h-2 w-2 rounded-full bg-[#E5484D] text-[#E5484D]" />
            )}
          </button>

          {notifOpen && (
            <div className="rise absolute right-0 top-[calc(100%+8px)] w-96 max-w-[92vw] overflow-hidden rounded-2xl border border-line bg-white shadow-2xl z-40">
              <div className="flex items-center justify-between border-b border-line bg-canvas/50 px-4 py-3">
                <span className="text-xs font-bold text-ink">
                  Activity &amp; Alerts ({unreadCount} unread)
                </span>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      className="text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="p-1 text-ink-muted hover:text-ink rounded cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <ul className="max-h-[340px] overflow-y-auto divide-y divide-line/60">
                {notifications.length === 0 ? (
                  <li className="px-4 py-6 text-center text-xs text-ink-muted">Nothing new right now.</li>
                ) : (
                  notifications.map((n) => {
                    const isUnread = !readIds.includes(n.id);
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            onSelectNotification(n);
                          }}
                          className={`flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-[#F3F7F5] transition-colors cursor-pointer ${
                            isUnread ? "bg-indigo-50/40" : "bg-white"
                          }`}
                        >
                          <span className="flex-1 min-w-0">
                            <strong className="block text-xs font-bold text-ink truncate">{n.title}</strong>
                            <span className="block text-[11px] text-ink-muted truncate mt-0.5">{n.detail}</span>
                          </span>
                          {isUnread && <span className="h-2 w-2 rounded-full bg-brand shrink-0 mt-1" />}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
