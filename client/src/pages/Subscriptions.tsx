import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, HttpError } from "../lib/api";
import { fmtDate } from "../lib/format";
import type { Client, Plan, Paged, Subscription, SubscriptionStatus } from "../types";
import { Modal, Spinner, StatusBadge } from "../components/ui";

interface SubRow extends Omit<Subscription, "clientId" | "planId" | "applicationId"> {
  clientId: { _id: string; businessName: string; rucOrCedula: string; email?: string; status: string };
  planId: { _id: string; name: string; code: string; price: number; currency: string; billingCycle: string; graceDays: number };
  applicationId: { _id: string; name: string };
}

const FILTERS: Array<{ value: "" | SubscriptionStatus; label: string }> = [
  { value: "", label: "Todas" },
  { value: "active", label: "Activas" },
  { value: "grace", label: "En gracia" },
  { value: "suspended", label: "Suspendidas" },
  { value: "cancelled", label: "Canceladas" },
];

export function SubscriptionsPage() {
  const [data, setData] = useState<Paged<SubRow> | null>(null);
  const [status, setStatus] = useState<"" | SubscriptionStatus>("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get<Paged<SubRow>>("/subscriptions", { status: status || undefined, page })
      .then(setData)
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [status, page]);

  useEffect(load, [load]);

  const act = async (sub: SubRow, action: "suspend" | "resume" | "cancel") => {
    const labels = { suspend: "suspender", resume: "reanudar", cancel: "cancelar" };
    let reason: string | undefined;
    if (action === "suspend" || action === "cancel") {
      reason = prompt(`Motivo para ${labels[action]}:`) ?? undefined;
      if (reason === null) return;
    }
    if (action === "cancel" && !confirm("¿Cancelar esta suscripción? Se cerrarán las facturas abiertas. Esta acción es terminal.")) return;
    try {
      await api.post(`/subscriptions/${sub._id}/${action}`, reason ? { reason } : {});
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Ciclo de vida</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Suscripciones</h1>
        </div>
        <button className="btn-primary" onClick={() => setModal(true)}>+ Nueva suscripción</button>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => { setStatus(f.value); setPage(1); }}
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition ${
              status === f.value
                ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}

      {!data ? (
        <Spinner />
      ) : data.items.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-4xl">🔄</p>
          <p className="mt-2 font-medium text-slate-300">Sin suscripciones</p>
          <p className="mt-1 text-sm text-slate-500">Asigna un plan a un cliente para empezar a facturar.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr>
                <th className="th">Cliente</th>
                <th className="th">Plan / App</th>
                <th className="th">Inicio</th>
                <th className="th">Próx. factura</th>
                <th className="th">Estado</th>
                <th className="th text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {data.items.map((s) => (
                <tr key={s._id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    <Link to={`/clients/${s.clientId._id}`} className="font-medium text-white hover:text-cyan-300">
                      {s.clientId.businessName}
                    </Link>
                    <p className="font-mono text-[11px] text-slate-600">{s.clientId.rucOrCedula}</p>
                  </td>
                  <td className="td">
                    <span className="text-slate-200">{s.planId.name}</span>
                    <p className="text-[11px] text-slate-600">{s.applicationId.name}</p>
                  </td>
                  <td className="td text-slate-400">{fmtDate(s.startDate)}</td>
                  <td className="td text-slate-400">
                    {s.status === "cancelled" ? "—" : fmtDate(s.nextInvoiceDate)}
                  </td>
                  <td className="td">
                    <StatusBadge status={s.status} />
                    {s.suspendReason && s.status === "suspended" && (
                      <p className="mt-1 max-w-[200px] truncate text-[11px] text-slate-600" title={s.suspendReason}>
                        {s.suspendReason}
                      </p>
                    )}
                  </td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      {s.status === "active" || s.status === "grace" ? (
                        <button className="btn-danger px-2.5 py-1 text-xs" onClick={() => void act(s, "suspend")}>Suspender</button>
                      ) : s.status === "suspended" ? (
                        <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => void act(s, "resume")}>Reanudar</button>
                      ) : null}
                      {s.status !== "cancelled" && (
                        <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => void act(s, "cancel")}>Cancelar</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.pages > 1 && (
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3">
              <p className="text-xs text-slate-500">Página {data.page} de {data.pages}</p>
              <div className="flex gap-2">
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Anterior</button>
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Siguiente →</button>
              </div>
            </div>
          )}
        </div>
      )}

      <NewSubscriptionModal
        open={modal}
        busy={busy}
        error={error}
        onClose={() => setModal(false)}
        onCreated={() => { setModal(false); load(); }}
        setBusy={setBusy}
        setError={setError}
      />
    </div>
  );
}

function NewSubscriptionModal({
  open,
  busy,
  error,
  onClose,
  onCreated,
  setBusy,
  setError,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onCreated: () => void;
  setBusy: (b: boolean) => void;
  setError: (e: string | null) => void;
}) {
  const [clients, setClients] = useState<Client[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [form, setForm] = useState({ clientId: "", planId: "", startDate: new Date().toISOString().slice(0, 10) });

  useEffect(() => {
    if (!open) return;
    api.get<Paged<Client>>("/clients", { limit: 100, status: "active" }).then((d) => setClients(d.items)).catch(() => undefined);
    api.get<{ items: Plan[] }>("/plans").then((d) => setPlans(d.items)).catch(() => undefined);
    setError(null);
  }, [open, setError]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/subscriptions", form);
      onCreated();
      setForm({ clientId: "", planId: "", startDate: new Date().toISOString().slice(0, 10) });
    } catch (err) {
      setError(err instanceof HttpError ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Nueva suscripción">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{error}</div>
        )}
        <div>
          <label className="label">Cliente *</label>
          <select className="input" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} required>
            <option value="">Selecciona…</option>
            {clients.map((c) => <option key={c._id} value={c._id}>{c.businessName} — {c.rucOrCedula}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Plan *</label>
          <select className="input" value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })} required>
            <option value="">Selecciona…</option>
            {plans.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name} — {p.price} {p.currency} / {p.billingCycle}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Fecha de inicio *</label>
          <input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
          <p className="mt-1.5 text-[11px] text-slate-600">
            El día de este fecha será el día de facturación recurrente de la suscripción.
          </p>
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Creando…" : "Crear suscripción"}</button>
        </div>
      </form>
    </Modal>
  );
}
