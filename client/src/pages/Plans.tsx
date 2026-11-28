import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api, HttpError } from "../lib/api";
import { money } from "../lib/format";
import type { Application, BillingCycle, Plan } from "../types";
import { Badge, Modal, Spinner } from "../components/ui";
import { cycleLabel } from "./Applications";

interface PlanRow extends Omit<Plan, "applicationId"> {
  subscriptionCount: number;
  applicationId: string | { _id: string; name: string };
}

const EMPTY = {
  applicationId: "",
  name: "",
  code: "",
  description: "",
  price: 0,
  currency: "USD",
  billingCycle: "monthly" as BillingCycle,
  graceDays: 7,
  trialDays: 0,
  features: "",
};

export function PlansPage() {
  const [params] = useSearchParams();
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [appFilter, setAppFilter] = useState(params.get("app") ?? "");
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const load = useCallback(() => {
    api
      .get<{ items: PlanRow[] }>("/plans", { applicationId: appFilter || undefined })
      .then((d) => setPlans(d.items))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [appFilter]);

  useEffect(() => {
    load();
    api.get<{ items: Application[] }>("/applications").then((d) => setApps(d.items)).catch(() => undefined);
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY, applicationId: appFilter || apps[0]?._id || "" });
    setModal(true);
  };

  const openEdit = (p: PlanRow) => {
    setEditing(p);
    setForm({
      applicationId: typeof p.applicationId === "object" ? p.applicationId._id : p.applicationId,
      name: p.name,
      code: p.code,
      description: p.description ?? "",
      price: p.price,
      currency: p.currency,
      billingCycle: p.billingCycle,
      graceDays: p.graceDays,
      trialDays: p.trialDays ?? 0,
      features: (p.features ?? []).join("\n"),
    });
    setModal(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload = {
      ...form,
      features: form.features.split("\n").map((f) => f.trim()).filter(Boolean),
      graceDays: Number(form.graceDays),
      trialDays: Number(form.trialDays),
      price: Number(form.price),
    };
    try {
      if (editing) await api.put(`/plans/${editing._id}`, payload);
      else await api.post("/plans", payload);
      setModal(false);
      load();
    } catch (err) {
      setError(err instanceof HttpError ? err.message : "Error guardando");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: PlanRow) => {
    if (!confirm(`¿Archivar el plan "${p.name}"?`)) return;
    try {
      await api.del(`/plans/${p._id}`);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string | number } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Catálogo</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Planes</h1>
        </div>
        <button className="btn-primary" onClick={openCreate}>+ Nuevo plan</button>
      </header>

      <div className="flex gap-3">
        <select className="input max-w-xs" value={appFilter} onChange={(e) => setAppFilter(e.target.value)}>
          <option value="">Todas las aplicaciones</option>
          {apps.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
        </select>
      </div>

      {error && !modal && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}

      {!plans ? (
        <Spinner />
      ) : plans.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-4xl">📋</p>
          <p className="mt-2 font-medium text-slate-300">No hay planes</p>
          <p className="mt-1 text-sm text-slate-500">Crea un plan con su precio, ciclo de facturación y días de gracia.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <div key={p._id} className="card relative overflow-hidden p-5">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/60 to-transparent" />
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-violet-400/80">{p.code}</p>
                  <h3 className="mt-1 text-lg font-semibold text-white">{p.name}</h3>
                  <p className="text-xs text-slate-500">
                    {typeof p.applicationId === "object" ? p.applicationId.name : ""}
                  </p>
                </div>
                <Badge color="violet">{p.subscriptionCount} subs</Badge>
              </div>

              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-white">{money(p.price, p.currency)}</span>
                <span className="text-sm text-slate-500">/ {cycleLabel(p.billingCycle).toLowerCase()}</span>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Badge color="amber">⏰ {p.graceDays} días de gracia</Badge>
                {p.trialDays > 0 && <Badge color="cyan">🎁 {p.trialDays} días prueba</Badge>}
              </div>

              {p.features?.length > 0 && (
                <ul className="mt-4 space-y-1.5 border-t border-white/[0.05] pt-4">
                  {p.features.slice(0, 5).map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-slate-400">
                      <span className="text-emerald-400">✓</span> {f}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4 flex gap-2">
                <button className="btn-ghost flex-1 px-3 py-1.5 text-xs" onClick={() => openEdit(p)}>Editar</button>
                <button className="btn-danger px-3 py-1.5 text-xs" onClick={() => void remove(p)} disabled={p.subscriptionCount > 0}
                  title={p.subscriptionCount > 0 ? "Tiene suscripciones activas" : ""}>
                  Archivar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title={editing ? "Editar plan" : "Nuevo plan"} wide>
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Aplicación *</label>
            <select className="input" value={form.applicationId} onChange={set("applicationId")} required disabled={Boolean(editing)}>
              <option value="">Selecciona…</option>
              {apps.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Nombre *</label>
            <input className="input" value={form.name} onChange={set("name")} placeholder="Plan Pro" required />
          </div>
          <div>
            <label className="label">Código *</label>
            <input className="input font-mono uppercase" value={form.code} onChange={set("code")} placeholder="PRO-01" required />
          </div>
          <div>
            <label className="label">Precio *</label>
            <input type="number" step="0.01" min="0" className="input" value={form.price} onChange={set("price")} required />
          </div>
          <div>
            <label className="label">Moneda</label>
            <input className="input font-mono uppercase" value={form.currency} onChange={set("currency")} maxLength={3} />
          </div>
          <div>
            <label className="label">Ciclo de facturación</label>
            <select className="input" value={form.billingCycle} onChange={set("billingCycle")}>
              <option value="monthly">Mensual</option>
              <option value="quarterly">Trimestral</option>
              <option value="semiannual">Semestral</option>
              <option value="annual">Anual</option>
            </select>
          </div>
          <div>
            <label className="label">Días de gracia (corte automático)</label>
            <input type="number" min="0" max="60" className="input" value={form.graceDays} onChange={set("graceDays")} />
            <p className="mt-1 text-[11px] text-slate-600">Días tras el vencimiento antes de suspender.</p>
          </div>
          <div>
            <label className="label">Días de prueba</label>
            <input type="number" min="0" max="365" className="input" value={form.trialDays} onChange={set("trialDays")} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Descripción</label>
            <input className="input" value={form.description} onChange={set("description")} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Características (una por línea)</label>
            <textarea className="input min-h-[90px]" value={form.features} onChange={set("features")} placeholder={"25 usuarios\n100 GB storage\nAPI access"} />
          </div>
          {error && (
            <div className="sm:col-span-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              {error}
            </div>
          )}
          <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setModal(false)}>Cancelar</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar plan"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
