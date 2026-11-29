import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, HttpError } from "../lib/api";
import { fmtDate, fmtDateTime, money, timeAgo } from "../lib/format";
import type { Application, AppHealth, Plan } from "../types";
import { Badge, HealthDot, Modal, Spinner, StatusBadge, StatCard } from "../components/ui";

export function ApplicationsPage() {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", webhookUrl: "" });
  const [busy, setBusy] = useState(false);
  const [createdKey, setCreatedKey] = useState<{ app: string; key: string } | null>(null);

  const load = useCallback(() => {
    api
      .get<{ items: Application[] }>("/applications")
      .then((d) => setApps(d.items))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, []);

  useEffect(load, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ application: Application; apiKey: string }>("/applications", form);
      setModal(false);
      setForm({ name: "", description: "", webhookUrl: "" });
      setCreatedKey({ app: res.application.name, key: res.apiKey });
      load();
    } catch (err) {
      setError(err instanceof HttpError ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const rotate = async (app: Application) => {
    if (!confirm(`¿Rotar la API key de "${app.name}"? La anterior dejará de funcionar.`)) return;
    try {
      const res = await api.post<{ apiKey: string }>(`/applications/${app._id}/rotate-key`);
      setCreatedKey({ app: app.name, key: res.apiKey });
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Integraciones</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Aplicaciones conectadas</h1>
        </div>
        <button className="btn-primary" onClick={() => setModal(true)}>+ Conectar aplicación</button>
      </header>

      {error && !createdKey && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}

      {!apps ? (
        <Spinner />
      ) : apps.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 p-12 text-center">
          <div className="text-4xl">🔌</div>
          <p className="font-medium text-slate-300">Ninguna aplicación conectada</p>
          <p className="max-w-md text-sm text-slate-500">
            Registra tu primera aplicación para obtener una API key y conectar el SAS Agent.
          </p>
          <button className="btn-primary mt-2" onClick={() => setModal(true)}>+ Conectar aplicación</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {apps.map((app) => (
            <div key={app._id} className="card group relative overflow-hidden p-5 transition hover:border-cyan-500/30">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent opacity-0 transition group-hover:opacity-100" />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500/20 to-blue-600/20 text-lg">
                    📦
                  </div>
                  <div>
                    <Link to={`/applications/${app._id}`} className="font-semibold text-white hover:text-cyan-300">
                      {app.name}
                    </Link>
                    <p className="text-xs text-slate-500">{app.description ?? "Sin descripción"}</p>
                  </div>
                </div>
                <HealthDot health={app.health} />
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 border-y border-white/[0.05] py-3 text-center">
                <div>
                  <p className="text-lg font-bold text-white">{app.planCount ?? 0}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-600">Planes</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-white">{app.activeSubscriptions ?? 0}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-600">Clientes</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-cyan-300">{money(app.mrr ?? 0)}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-600">MRR</p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>Heartbeat: {timeAgo(app.lastHeartbeatAt)}</span>
                {app.apiKeyPrefix && <span className="font-mono">{app.apiKeyPrefix}…</span>}
              </div>

              <div className="mt-4 flex gap-2">
                <Link to={`/applications/${app._id}`} className="btn-ghost flex-1 px-3 py-1.5 text-xs">
                  Gestionar
                </Link>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => void rotate(app)}>
                  Rotar key
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title="Conectar nueva aplicación">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">Nombre *</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Mi App SaaS" required />
          </div>
          <div>
            <label className="label">Descripción</label>
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Para qué sirve esta aplicación" />
          </div>
          <div>
            <label className="label">Webhook URL (opcional)</label>
            <input className="input font-mono text-xs" value={form.webhookUrl} onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} placeholder="https://tuapp.com/webhooks/sas" />
            <p className="mt-1.5 text-[11px] text-slate-600">
              Recibirá eventos firmados (HMAC-SHA256) de suspensión, pago y vencimiento.
            </p>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setModal(false)}>Cancelar</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Generando…" : "Crear y obtener API key"}</button>
          </div>
        </form>
      </Modal>

      <ApiKeyModal data={createdKey} onClose={() => setCreatedKey(null)} />
    </div>
  );
}

export function ApiKeyModal({ data, onClose }: { data: { app: string; key: string } | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(data)} onClose={onClose} title="🔑 API key generada">
      {data && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            ⚠️ <strong>Guárdala ahora:</strong> por seguridad solo se muestra una vez. Si la pierdes,
            podrás rotarla desde la aplicación.
          </div>
          <div>
            <p className="label">Aplicación</p>
            <p className="font-medium text-white">{data.app}</p>
          </div>
          <div>
            <p className="label">API key</p>
            <div className="flex gap-2">
              <input readOnly className="input font-mono text-xs" value={data.key} onFocus={(e) => e.currentTarget.select()} />
              <button className="btn-ghost shrink-0 px-3 text-xs" onClick={() => void navigator.clipboard.writeText(data.key)}>
                Copiar
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Úsala en el header <code className="font-mono text-cyan-400">X-API-Key</code> o en la variable
            de entorno <code className="font-mono text-cyan-400">SAS_API_KEY</code> del SAS Agent.
          </p>
          <div className="flex justify-end">
            <button className="btn-primary" onClick={onClose}>Entendido</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Application detail: config, plans, heartbeat + monitoring charts. */
export function ApplicationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{
    application: Application;
    plans: Plan[];
    subscriptionBreakdown: Array<{ _id: string; count: number }>;
    recentEvents: Array<{ _id: string; type: string; message?: string; createdAt: string }>;
    businesses: Array<{
      _id: string;
      clientId: { _id: string; businessName: string; rucOrCedula: string; externalId?: string; email?: string; status: string };
      planId: { _id: string; name: string; code: string; price: number; currency: string; billingCycle: string; graceDays: number };
      status: string;
      nextInvoiceDate: string;
      billingDay: number;
      suspendReason?: string;
    }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [keyModal, setKeyModal] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"idle" | "busy" | "ok" | "err">("idle");
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const requestSync = async () => {
    setSyncState("busy");
    setSyncMsg(null);
    try {
      const r = await api.post<{ delivered: boolean; hint: string }>(
        `/applications/${id}/request-sync`
      );
      setSyncState(r.delivered ? "ok" : "err");
      setSyncMsg(r.hint);
      if (r.delivered) setTimeout(() => setSyncState("idle"), 4000);
    } catch (err) {
      setSyncState("err");
      setSyncMsg(err instanceof HttpError ? err.message : "Error");
    }
  };

  const load = useCallback(() => {
    api
      .get<never>(`/applications/${id}`)
      .then((d) => setData(d as unknown as typeof data))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [id]);

  useEffect(load, [load]);

  if (error) return <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>;
  if (!data) return <Spinner />;

  const { application: app, plans, subscriptionBreakdown, recentEvents, businesses } = data;
  const totalSubs = subscriptionBreakdown.reduce((a, r) => a + r.count, 0);

  const saveWebhook = async (webhookUrl: string) => {
    try {
      await api.put(`/applications/${app._id}`, { webhookUrl });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  const rotate = async () => {
    if (!confirm("¿Rotar API key? La actual dejará de funcionar inmediatamente.")) return;
    try {
      const res = await api.post<{ apiKey: string }>(`/applications/${app._id}/rotate-key`);
      setKeyModal(res.apiKey);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/applications" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">← Volver</Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-white">{app.name}</h1>
            <HealthDot health={app.health} />
            <StatusBadge status={app.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">{app.description}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => void rotate()}>🔄 Rotar API key</button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard accent="cyan" label="Suscriptores" value={String(totalSubs)} sub={`${plans.length} planes activos`} />
        <StatCard accent="violet" label="MRR" value={money(app.mrr ?? 0)} sub={`Total histórico ${money(app.totalRevenue ?? 0)}`} />
        <StatCard accent="green" label="Heartbeat" value={timeAgo(app.lastHeartbeatAt)} sub={app.agentVersion ? `Agent v${app.agentVersion}` : "Sin agente"} />
        <StatCard accent="amber" label="Facturas cobradas 30d" value={money(app.totalRevenue ?? 0)} sub={`Key: ${app.apiKeyPrefix ?? "—"}…`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Config */}
        <div className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-white">Configuración de integración</h2>
          <div className="space-y-4">
            <div>
              <label className="label">API key</label>
              <div className="flex gap-2">
                <input readOnly className="input font-mono text-xs" value={`${app.apiKeyPrefix ?? ""}•••••••••••••••• (oculta)`} />
                <button className="btn-ghost shrink-0 px-3 text-xs" onClick={() => void rotate()}>Rotar</button>
              </div>
            </div>
            <div>
              <label className="label">Webhook URL</label>
              <WebhookForm initial={app.webhookUrl ?? ""} onSave={saveWebhook} saved={saved} />
              <p className="mt-1.5 text-[11px] text-slate-600">
                Eventos: subscription.suspended / resumed / cancelled · invoice.created / paid / overdue ·
                <b> businesses.sync_requested</b>. Firmados con HMAC-SHA256 en{" "}
                <code className="font-mono">X-SAS-Signature</code>.
              </p>
              <button
                className="btn-ghost mt-2 px-3 py-1.5 text-xs"
                disabled={syncState === "busy"}
                onClick={() => void requestSync()}
              >
                {syncState === "busy"
                  ? "Enviando…"
                  : syncState === "ok"
                    ? "✓ Solicitud enviada"
                    : syncState === "err"
                      ? "✗ Reintentar"
                      : "🔄 Solicitar sincronización de negocios"}
              </button>
              {syncMsg && <p className="mt-1.5 text-[11px] text-slate-500">{syncMsg}</p>}
              <p className="mt-1 text-[11px] text-slate-600">
                Dispara <code className="font-mono">businesses.sync_requested</code> en tu app; la
                respuesta debe ser un <code className="font-mono">POST /integrations/businesses/sync</code> con tu lista.
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-base-950/60 p-4">
              <p className="label">Conexión rápida</p>
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-cyan-300/90">{`# .env del SAS Agent
SAS_API_KEY=<tu-api-key>
SAS_PLATFORM_URL=http://localhost:4000`}</pre>
            </div>
          </div>
        </div>

        {/* Plans */}
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">Planes</h2>
            <Link to={`/plans?app=${app._id}`} className="text-xs font-medium text-cyan-400 hover:text-cyan-300">Administrar →</Link>
          </div>
          <table className="w-full">
            <thead className="bg-white/[0.02]">
              <tr>
                <th className="th">Plan</th>
                <th className="th text-right">Precio</th>
                <th className="th">Ciclo</th>
                <th className="th text-right">Gracia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {plans.map((p) => (
                <tr key={p._id}>
                  <td className="td">
                    <span className="font-medium text-white">{p.name}</span>
                    <p className="font-mono text-[10px] text-slate-600">{p.code}</p>
                  </td>
                  <td className="td text-right font-medium text-white">{money(p.price, p.currency)}</td>
                  <td className="td text-slate-400">{cycleLabel(p.billingCycle)}</td>
                  <td className="td text-right">
                    <Badge color="amber">{p.graceDays} d</Badge>
                  </td>
                </tr>
              ))}
              {plans.length === 0 && (
                <tr><td colSpan={4} className="td py-6 text-center text-slate-600">Sin planes aún.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Negocios de esta aplicación — el espejo del panel de GET /integrations/businesses */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Negocios suscritos</h2>
            <p className="text-xs text-slate-500">
              Los IDs que tu aplicación usa para consultar acceso y suspender (
              <code className="font-mono text-cyan-400">GET /integrations/businesses</code>)
            </p>
          </div>
          <Badge color="cyan">{businesses.length} negocios</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-white/[0.02]">
              <tr>
                <th className="th">Código (tu ID)</th>
                <th className="th">Negocio</th>
                <th className="th">RUC / Cédula</th>
                <th className="th">Plan</th>
                <th className="th text-right">Precio</th>
                <th className="th">Próx. factura</th>
                <th className="th">Estado</th>
                <th className="th">Acceso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {businesses.map((b) => (
                <tr key={b._id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    {b.clientId?.externalId ? (
                      <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-xs font-medium text-cyan-300">
                        {b.clientId.externalId}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-600">— sin código —</span>
                    )}
                  </td>
                  <td className="td">
                    <Link to={`/clients/${b.clientId?._id}`} className="font-medium text-white hover:text-cyan-300">
                      {b.clientId?.businessName}
                    </Link>
                    {b.clientId?.email && <p className="text-[11px] text-slate-600">{b.clientId.email}</p>}
                  </td>
                  <td className="td font-mono text-xs text-slate-400">{b.clientId?.rucOrCedula}</td>
                  <td className="td text-slate-300">
                    {b.planId?.name}
                    <p className="font-mono text-[10px] text-slate-600">{b.planId?.code}</p>
                  </td>
                  <td className="td text-right font-medium text-white">
                    {money(b.planId?.price ?? 0, b.planId?.currency ?? "USD")}
                  </td>
                  <td className="td text-slate-400">{fmtDate(b.nextInvoiceDate)}</td>
                  <td className="td"><StatusBadge status={b.status} /></td>
                  <td className="td">
                    {b.status === "active" && <Badge color="green">✓ Activo</Badge>}
                    {b.status === "grace" && <Badge color="amber">⚠ Gracia</Badge>}
                    {b.status === "suspended" && <Badge color="rose">✂ Cortado</Badge>}
                    {b.status === "cancelled" && <Badge color="slate">Cancelado</Badge>}
                  </td>
                </tr>
              ))}
              {businesses.length === 0 && (
                <tr>
                  <td colSpan={8} className="td py-8 text-center text-slate-600">
                    Sin negocios — crea un cliente y asócialo a un plan de esta aplicación.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Activity */}
      <div className="card overflow-hidden">
        <div className="border-b border-white/[0.06] px-5 py-4">
          <h2 className="text-sm font-semibold text-white">Eventos recientes</h2>
        </div>
        <ul className="max-h-[320px] divide-y divide-white/[0.04] overflow-y-auto">
          {recentEvents.map((ev) => (
            <li key={ev._id} className="flex items-center justify-between px-5 py-3">
              <div>
                <p className="text-sm text-slate-300">{ev.message ?? ev.type}</p>
                <p className="text-[11px] text-slate-600">{ev.type}</p>
              </div>
              <span className="text-xs text-slate-500">{fmtDateTime(ev.createdAt)}</span>
            </li>
          ))}
          {recentEvents.length === 0 && (
            <li className="px-5 py-8 text-center text-sm text-slate-600">Sin eventos.</li>
          )}
        </ul>
      </div>

      <Modal open={Boolean(keyModal)} onClose={() => setKeyModal(null)} title="🔑 Nueva API key">
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            ⚠️ La key anterior fue revocada. Guarda esta nueva.
          </div>
          <div className="flex gap-2">
            <input readOnly className="input font-mono text-xs" value={keyModal ?? ""} onFocus={(e) => e.currentTarget.select()} />
            <button className="btn-ghost shrink-0 px-3 text-xs" onClick={() => void navigator.clipboard.writeText(keyModal ?? "")}>Copiar</button>
          </div>
          <div className="flex justify-end">
            <button className="btn-primary" onClick={() => setKeyModal(null)}>Entendido</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function WebhookForm({ initial, onSave, saved }: { initial: string; onSave: (v: string) => void; saved: boolean }) {
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial]);
  return (
    <div className="flex gap-2">
      <input className="input font-mono text-xs" value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://tuapp.com/webhooks/sas" />
      <button className="btn-ghost shrink-0 px-3 text-xs" onClick={() => onSave(value)}>
        {saved ? "✓ Guardado" : "Guardar"}
      </button>
    </div>
  );
}

export function cycleLabel(c: string): string {
  return { monthly: "Mensual", quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual" }[c] ?? c;
}
