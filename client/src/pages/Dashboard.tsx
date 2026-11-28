import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, HttpError } from "../lib/api";
import { fmtDate, fmtDateTime, money, monthLabel, timeAgo } from "../lib/format";
import type { DashboardStats } from "../types";
import { Badge, HealthDot, Spinner, StatCard, StatusBadge } from "../components/ui";

const tooltipStyle = {
  contentStyle: {
    background: "#0d1322",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 10,
    fontSize: 12,
  },
  labelStyle: { color: "#94a3b8" },
  itemStyle: { color: "#e2e8f0" },
};

export function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DashboardStats>("/stats/dashboard")
      .then(setStats)
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error cargando datos"));
  }, []);

  if (error) {
    return (
      <div className="card border-rose-500/30 p-6 text-sm text-rose-300">{error}</div>
    );
  }
  if (!stats) return <Spinner label="Sincronizando telemetría…" />;

  const { revenue, clients, subscriptions, invoices } = stats;

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">
            Centro de control
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Panel general</h1>
        </div>
        <div className="flex gap-2">
          <Link to="/invoices" className="btn-ghost">Ver facturas</Link>
          <Link to="/clients" className="btn-primary">+ Nuevo cliente</Link>
        </div>
      </header>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          accent="cyan"
          label="Ingresos del mes"
          value={money(revenue.thisMonth)}
          sub={
            <span className={revenue.growthPct >= 0 ? "text-emerald-400" : "text-rose-400"}>
              {revenue.growthPct >= 0 ? "▲" : "▼"} {Math.abs(revenue.growthPct)}% vs mes anterior
            </span>
          }
          icon={<span className="text-base">💰</span>}
        />
        <StatCard
          accent="violet"
          label="MRR recurrente"
          value={money(revenue.mrr)}
          sub={`Acumulado ${money(revenue.thisYear)} en ${new Date().getFullYear()}`}
          icon={<span className="text-base">📈</span>}
        />
        <StatCard
          accent="green"
          label="Clientes activos"
          value={String(clients.active)}
          sub={`${clients.total} en total · ${clients.newThisMonth} nuevos este mes`}
          icon={<span className="text-base">👥</span>}
        />
        <StatCard
          accent={invoices.overdue > 0 ? "rose" : "amber"}
          label="Suscripciones"
          value={String(subscriptions.active)}
          sub={
            <span>
              {subscriptions.grace} en gracia · {subscriptions.suspended} suspendidas
              {invoices.overdue > 0 && (
                <span className="text-rose-400"> · {invoices.overdue} vencidas</span>
              )}
            </span>
          }
          icon={<span className="text-base">🔄</span>}
        />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Ingresos mensuales</h2>
              <p className="text-xs text-slate-500">Facturas pagadas · últimos 12 meses</p>
            </div>
            <Badge color="cyan">{money(revenue.thisYear)} en {new Date().getFullYear()}</Badge>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.revenueByMonth}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="month" tickFormatter={monthLabel} stroke="#475569" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#475569" fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => `$${v}`} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [money(v), "Ingresos"]} labelFormatter={(l) => monthLabel(String(l))} />
                <Area type="monotone" dataKey="revenue" stroke="#22d3ee" strokeWidth={2} fill="url(#rev)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="text-sm font-semibold text-white">Estado de facturas</h2>
          <p className="mb-4 text-xs text-slate-500">Distribución actual</p>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[
                { name: "Pagadas", value: invoices.paid, color: "#34d399" },
                { name: "Pendientes", value: invoices.pending, color: "#fbbf24" },
                { name: "Vencidas", value: invoices.overdue, color: "#fb7185" },
              ]}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="name" stroke="#475569" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#475569" fontSize={11} tickLine={false} axisLine={false} width={32} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {[{ color: "#34d399" }, { color: "#fbbf24" }, { color: "#fb7185" }].map((c, i) => (
                    <Cell key={i} fill={c.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {invoices.overdueAmount > 0 && (
            <p className="mt-3 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              ⚠️ {money(invoices.overdueAmount)} vencidos — se cortará el servicio automáticamente al
              expirar la gracia.
            </p>
          )}
        </div>
      </div>

      {/* Monitoring */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Monitoreo de aplicaciones</h2>
            <p className="text-xs text-slate-500">Heartbeat en tiempo real vía SAS Agent</p>
          </div>
          <Link to="/applications" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
            Gestionar →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-white/[0.02]">
              <tr>
                <th className="th">Aplicación</th>
                <th className="th">Estado</th>
                <th className="th">Último heartbeat</th>
                <th className="th text-right">Suscriptores</th>
                <th className="th text-right">MRR</th>
                <th className="th text-right">Uptime 30d</th>
                <th className="th text-right">Ingresos 30d</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {stats.applications.map((app) => (
                <tr key={app.id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    <Link to={`/applications/${app.id}`} className="font-medium text-white hover:text-cyan-300">
                      {app.name}
                    </Link>
                    {app.agentVersion && (
                      <span className="ml-2 font-mono text-[10px] text-slate-600">v{app.agentVersion}</span>
                    )}
                  </td>
                  <td className="td"><HealthDot health={app.health} /></td>
                  <td className="td text-slate-400">{timeAgo(app.lastHeartbeatAt)}</td>
                  <td className="td text-right">{app.activeSubscriptions}</td>
                  <td className="td text-right font-medium text-white">{money(app.mrr)}</td>
                  <td className="td text-right">
                    <span className={app.uptimePct >= 99 ? "text-emerald-400" : app.uptimePct >= 90 ? "text-amber-400" : "text-rose-400"}>
                      {app.uptimePct}%
                    </span>
                  </td>
                  <td className="td text-right text-slate-400">{money(app.revenue30d)}</td>
                </tr>
              ))}
              {stats.applications.length === 0 && (
                <tr>
                  <td colSpan={7} className="td py-8 text-center text-slate-600">
                    No hay aplicaciones conectadas aún.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent invoices + activity */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">Facturas recientes</h2>
            <Link to="/invoices" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">Ver todas →</Link>
          </div>
          <table className="w-full">
            <tbody className="divide-y divide-white/[0.04]">
              {stats.recentInvoices.map((inv) => (
                <tr key={inv._id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    <Link to={`/invoices/${inv._id}`} className="font-mono text-xs font-medium text-white hover:text-cyan-300">
                      {inv.number}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {typeof inv.clientId === "object" ? inv.clientId.businessName : ""}
                    </p>
                  </td>
                  <td className="td text-right text-slate-400">{fmtDate(inv.issueDate)}</td>
                  <td className="td text-right font-medium text-white">{money(inv.total, inv.currency)}</td>
                  <td className="td text-right"><StatusBadge status={inv.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card overflow-hidden">
          <div className="border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">Actividad del sistema</h2>
          </div>
          <ul className="max-h-[340px] divide-y divide-white/[0.04] overflow-y-auto">
            {stats.recentActivity.map((ev) => (
              <li key={ev._id} className="flex items-start gap-3 px-5 py-3">
                <span className="mt-0.5 text-xs">{activityIcon(ev.type)}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-300">{ev.message ?? ev.type}</p>
                  <p className="text-[11px] text-slate-600">
                    {ev.type} · {fmtDateTime(ev.createdAt)}
                  </p>
                </div>
              </li>
            ))}
            {stats.recentActivity.length === 0 && (
              <li className="px-5 py-8 text-center text-sm text-slate-600">Sin actividad registrada.</li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}

function activityIcon(type: string): string {
  if (type.startsWith("invoice.paid")) return "✅";
  if (type.startsWith("invoice.created")) return "🧾";
  if (type.includes("overdue")) return "⚠️";
  if (type.includes("suspended")) return "⛔";
  if (type.includes("resumed")) return "▶️";
  if (type.includes("login")) return "🔐";
  if (type.includes("application")) return "🔌";
  if (type.includes("client")) return "👤";
  return "•";
}
