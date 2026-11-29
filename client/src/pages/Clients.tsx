import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, HttpError } from "../lib/api";
import { fmtDate, money } from "../lib/format";
import type { Client, Invoice, Paged, Plan, Subscription } from "../types";
import { Badge, EmptyState, Modal, Spinner, StatusBadge } from "../components/ui";

const EMPTY: Partial<Client> = {
  rucOrCedula: "",
  externalId: "",
  businessName: "",
  tradeName: "",
  email: "",
  phone: "",
  address: "",
  postalCode: "",
  city: "",
  country: "",
  notes: "",
  status: "active",
};

export function ClientsPage() {
  const [data, setData] = useState<Paged<Client> | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get<Paged<Client>>("/clients", { page, search: search || undefined, status: status || undefined })
      .then(setData)
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce search
    return () => clearTimeout(t);
  }, [load]);

  const remove = async (c: Client) => {
    if (!confirm(`¿Archivar cliente "${c.businessName}"?`)) return;
    try {
      await api.del(`/clients/${c._id}`);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Directorio</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Clientes</h1>
        </div>
        <button className="btn-primary" onClick={() => { setEditing(null); setModal(true); }}>
          + Nuevo cliente
        </button>
      </header>

      <div className="flex flex-wrap gap-3">
        <input
          className="input max-w-xs"
          placeholder="Buscar por razón social, RUC o email…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select className="input max-w-[180px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Todos los estados</option>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
          <option value="archived">Archivados</option>
        </select>
      </div>

      {error && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}
      {!data ? (
        <Spinner />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No se encontraron clientes"
          hint="Crea tu primer cliente con su RUC/Cédula, razón social y dirección."
          action={<button className="btn-primary" onClick={() => setModal(true)}>+ Nuevo cliente</button>}
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr>
                <th className="th">Código / RUC</th>
                <th className="th">Razón social</th>
                <th className="th">Ubicación</th>
                <th className="th">Contacto</th>
                <th className="th">Estado</th>
                <th className="th text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {data.items.map((c) => (
                <tr key={c._id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    {c.externalId && (
                      <span className="mr-2 rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300">
                        {c.externalId}
                      </span>
                    )}
                    <span className="font-mono text-xs text-slate-400">{c.rucOrCedula}</span>
                  </td>
                  <td className="td">
                    <Link to={`/clients/${c._id}`} className="font-medium text-white hover:text-cyan-300">
                      {c.businessName}
                    </Link>
                    {c.tradeName && <p className="text-xs text-slate-500">{c.tradeName}</p>}
                  </td>
                  <td className="td text-slate-400">
                    {c.address}
                    <p className="text-xs text-slate-600">CP {c.postalCode} · {c.city}</p>
                  </td>
                  <td className="td text-slate-400">
                    {c.email ?? "—"}
                    <p className="text-xs text-slate-600">{c.phone ?? ""}</p>
                  </td>
                  <td className="td"><StatusBadge status={c.status} /></td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => { setEditing(c); setModal(true); }}>
                        Editar
                      </button>
                      {c.status !== "archived" && (
                        <button className="btn-danger px-2.5 py-1 text-xs" onClick={() => void remove(c)}>
                          Archivar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.pages > 1 && (
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3">
              <p className="text-xs text-slate-500">
                Página {data.page} de {data.pages} · {data.total} clientes
              </p>
              <div className="flex gap-2">
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ← Anterior
                </button>
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
                  Siguiente →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ClientModal
        open={modal}
        editing={editing}
        busy={busy}
        error={error}
        onClose={() => setModal(false)}
        onSubmit={async (form) => {
          setBusy(true);
          setError(null);
          try {
            if (editing) await api.put(`/clients/${editing._id}`, form);
            else await api.post("/clients", form);
            setModal(false);
            load();
          } catch (err) {
            setError(err instanceof HttpError ? err.message : "Error guardando");
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}

function ClientModal({
  open,
  editing,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing: Client | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (form: Partial<Client>) => Promise<void>;
}) {
  const [form, setForm] = useState<Partial<Client>>(EMPTY);

  useEffect(() => {
    if (open) setForm(editing ? { ...editing } : { ...EMPTY });
  }, [open, editing]);

  const set = (k: keyof Client) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onSubmit(form);
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Editar cliente" : "Nuevo cliente"} wide>
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div className="sm:col-span-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label className="label">RUC / Cédula *</label>
          <input className="input font-mono" value={form.rucOrCedula ?? ""} onChange={set("rucOrCedula")} placeholder="1792145876001" required />
        </div>
        <div>
          <label className="label">Código de negocio (tu app)</label>
          <input className="input font-mono uppercase" value={form.externalId ?? ""} onChange={set("externalId")} placeholder="NEG-1042" maxLength={60} />
          <p className="mt-1 text-[11px] text-slate-600">ID que usa tu aplicación (ISP). Aceptado en la API para acceso/suspensión.</p>
        </div>
        <div>
          <label className="label">Nombre comercial</label>
          <input className="input" value={form.tradeName ?? ""} onChange={set("tradeName")} placeholder="Andes" />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Razón social *</label>
          <input className="input" value={form.businessName ?? ""} onChange={set("businessName")} placeholder="Comercial Andes S.A." required />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Dirección *</label>
          <input className="input" value={form.address ?? ""} onChange={set("address")} placeholder="Av. Amazonas 1234" required />
        </div>
        <div>
          <label className="label">Código postal *</label>
          <input className="input" value={form.postalCode ?? ""} onChange={set("postalCode")} placeholder="170150" required />
        </div>
        <div>
          <label className="label">Ciudad</label>
          <input className="input" value={form.city ?? ""} onChange={set("city")} placeholder="Quito" />
        </div>
        <div>
          <label className="label">País</label>
          <input className="input" value={form.country ?? ""} onChange={set("country")} placeholder="Ecuador" />
        </div>
        <div>
          <label className="label">Teléfono</label>
          <input className="input" value={form.phone ?? ""} onChange={set("phone")} placeholder="+593 99 000 0000" />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Email</label>
          <input type="email" className="input" value={form.email ?? ""} onChange={set("email")} placeholder="info@andes.com" />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Notas</label>
          <textarea className="input min-h-[70px]" value={form.notes ?? ""} onChange={set("notes")} />
        </div>

        <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Guardando…" : editing ? "Guardar cambios" : "Crear cliente"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Client detail: subscriptions + invoices history. */
export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{
    client: Client;
    subscriptions: Array<Subscription & { planId: Plan | string; applicationId: { name: string } | string }>;
    invoices: Invoice[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<never>(`/clients/${id}`)
      .then((d) => setData(d as unknown as typeof data))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [id]);

  if (error) return <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>;
  if (!data) return <Spinner />;

  const { client, subscriptions, invoices } = data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/clients" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">← Volver a clientes</Link>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">{client.businessName}</h1>
          <p className="mt-1 font-mono text-sm text-slate-500">
            {client.rucOrCedula} · CP {client.postalCode}
          </p>
        </div>
        <StatusBadge status={client.status} />
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-1">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-400">Datos fiscales</h2>
          <dl className="space-y-3 text-sm">
            <Row label="Razón social" value={client.tradeName ? `${client.businessName} (${client.tradeName})` : client.businessName} />
            {client.externalId && <Row label="Código de negocio" value={client.externalId} />}
            <Row label="Dirección" value={client.address} />
            <Row label="Código postal" value={client.postalCode} />
            <Row label="Ciudad" value={client.city ?? "—"} />
            <Row label="País" value={client.country || "—"} />
            <Row label="Email" value={client.email ?? "—"} />
            <Row label="Teléfono" value={client.phone ?? "—"} />
            {client.notes && <Row label="Notas" value={client.notes} />}
          </dl>
        </div>

        <div className="card overflow-hidden lg:col-span-2">
          <div className="border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">Suscripciones</h2>
          </div>
          {subscriptions.length === 0 ? (
            <p className="p-6 text-sm text-slate-600">Este cliente no tiene suscripciones.</p>
          ) : (
            <table className="w-full">
              <thead className="bg-white/[0.02]">
                <tr>
                  <th className="th">Plan</th>
                  <th className="th">Aplicación</th>
                  <th className="th">Inicio</th>
                  <th className="th">Próxima factura</th>
                  <th className="th">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {subscriptions.map((s) => (
                  <tr key={s._id}>
                    <td className="td font-medium text-white">
                      {typeof s.planId === "object" ? s.planId.name : s.planId}
                    </td>
                    <td className="td text-slate-400">
                      {typeof s.applicationId === "object" ? s.applicationId.name : ""}
                    </td>
                    <td className="td text-slate-400">{fmtDate(s.startDate)}</td>
                    <td className="td text-slate-400">
                      {s.status === "cancelled" ? "—" : fmtDate(s.nextInvoiceDate)}
                    </td>
                    <td className="td"><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-white/[0.06] px-5 py-4">
          <h2 className="text-sm font-semibold text-white">Facturas (últimas 20)</h2>
        </div>
        <table className="w-full">
          <thead className="bg-white/[0.02]">
            <tr>
              <th className="th">Número</th>
              <th className="th">Emisión</th>
              <th className="th">Vencimiento</th>
              <th className="th text-right">Total</th>
              <th className="th">Estado</th>
              <th className="th text-right">PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {invoices.map((inv) => (
              <tr key={inv._id} className="transition hover:bg-white/[0.02]">
                <td className="td">
                  <Link to={`/invoices/${inv._id}`} className="font-mono text-xs font-medium text-white hover:text-cyan-300">
                    {inv.number}
                  </Link>
                </td>
                <td className="td text-slate-400">{fmtDate(inv.issueDate)}</td>
                <td className="td text-slate-400">{fmtDate(inv.dueDate)}</td>
                <td className="td text-right font-medium text-white">{money(inv.total, inv.currency)}</td>
                <td className="td"><StatusBadge status={inv.status} /></td>
                <td className="td text-right">
                  <a className="btn-ghost px-2.5 py-1 text-xs" href={`/api/v1/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer">
                    ⬇ PDF
                  </a>
                </td>
              </tr>
            ))}
            {invoices.length === 0 && (
              <tr><td colSpan={6} className="td py-6 text-center text-slate-600">Sin facturas.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">{label}</dt>
      <dd className="text-slate-300">{value}</dd>
    </div>
  );
}
