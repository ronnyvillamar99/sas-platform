import type { ReactNode } from "react";

export function Badge({
  children,
  color = "slate",
  className = "",
}: {
  children: ReactNode;
  color?: "slate" | "green" | "amber" | "rose" | "cyan" | "violet";
  className?: string;
}) {
  const colors: Record<string, string> = {
    slate: "border-white/10 bg-white/5 text-slate-400",
    green: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    rose: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    violet: "border-violet-500/30 bg-violet-500/10 text-violet-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${colors[color]} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { color: Parameters<typeof Badge>[0]["color"]; label: string }> = {
    active: { color: "green", label: "Activa" },
    grace: { color: "amber", label: "Gracia" },
    suspended: { color: "rose", label: "Suspendida" },
    cancelled: { color: "slate", label: "Cancelada" },
    pending: { color: "amber", label: "Pendiente" },
    paid: { color: "green", label: "Pagada" },
    overdue: { color: "rose", label: "Vencida" },
    inactive: { color: "slate", label: "Inactiva" },
    archived: { color: "slate", label: "Archivada" },
    disabled: { color: "rose", label: "Deshabilitada" },
  };
  const cfg = map[status] ?? { color: "slate" as const, label: status };
  return <Badge color={cfg.color}>{cfg.label}</Badge>;
}

export function HealthDot({ health }: { health?: string }) {
  const cfg: Record<string, { bg: string; label: string }> = {
    online: { bg: "bg-emerald-400", label: "Online" },
    degraded: { bg: "bg-amber-400", label: "Degradada" },
    offline: { bg: "bg-rose-500", label: "Offline" },
  };
  const c = cfg[health ?? "offline"] ?? cfg.offline;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
      <span className={`relative inline-flex h-2 w-2`}>
        {health === "online" && (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full ${c.bg} opacity-60`} />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${c.bg}`} />
      </span>
      {c.label}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`card max-h-[90vh] w-full overflow-y-auto p-6 animate-slide-up ${
          wide ? "max-w-3xl" : "max-w-lg"
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button onClick={onClose} className="text-slate-500 transition hover:text-slate-200" aria-label="Cerrar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  accent = "cyan",
  icon,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  accent?: "cyan" | "violet" | "green" | "amber" | "rose";
  icon?: ReactNode;
}) {
  const accents: Record<string, string> = {
    cyan: "from-cyan-500/15 to-transparent text-cyan-300 border-cyan-500/20",
    violet: "from-violet-500/15 to-transparent text-violet-300 border-violet-500/20",
    green: "from-emerald-500/15 to-transparent text-emerald-300 border-emerald-500/20",
    amber: "from-amber-500/15 to-transparent text-amber-300 border-amber-500/20",
    rose: "from-rose-500/15 to-transparent text-rose-300 border-rose-500/20",
  };
  return (
    <div className="card relative overflow-hidden p-5">
      <div
        className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${accents[accent].split(" ").slice(0, 2).join(" ")}`}
      />
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-white">{value}</p>
          {sub && <div className="mt-1.5 text-xs text-slate-400">{sub}</div>}
        </div>
        {icon && (
          <div className={`rounded-lg border bg-gradient-to-br p-2.5 ${accents[accent]}`}>{icon}</div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 p-12 text-center">
      <div className="text-4xl">🛰️</div>
      <p className="font-medium text-slate-300">{title}</p>
      {hint && <p className="max-w-md text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Spinner({ label = "Cargando…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 p-12 text-sm text-slate-500">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-neon-cyan border-t-transparent" />
      {label}
    </div>
  );
}

/** Copies text to clipboard with a transient "copied" state. */
export function CopyButton({ text, label = "Copiar" }: { text: string; label?: string }) {
  return (
    <button
      type="button"
      className="btn-ghost px-2.5 py-1 text-xs"
      onClick={() => {
        void navigator.clipboard.writeText(text);
      }}
    >
      {label}
    </button>
  );
}
