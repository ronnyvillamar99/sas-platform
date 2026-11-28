import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, HttpError } from "../lib/api";
import { fmtDate, fmtDateTime, money } from "../lib/format";
import type { Invoice, InvoiceStatus, Paged } from "../types";
import { Modal, Spinner, StatCard, StatusBadge } from "../components/ui";

interface InvoiceSummary {
  count: number;
  total: number;
}

interface InvoiceRow extends Invoice {
  clientId: { _id: string; businessName: string; rucOrCedula: string };
  applicationId: { _id: string; name: string };
}

const FILTERS: Array<{ value: "" | InvoiceStatus; label: string }> = [
  { value: "", label: "Todas" },
  { value: "pending", label: "Pendientes" },
  { value: "paid", label: "Pagadas" },
  { value: "overdue", label: "Vencidas" },
  { value: "cancelled", label: "Anuladas" },
];

export function InvoicesPage() {
  const [data, setData] = useState<(Paged<InvoiceRow> & { summary: Record<string, InvoiceSummary> }) | null>(null);
  const [status, setStatus] = useState<"" | InvoiceStatus>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<Paged<InvoiceRow> & { summary: Record<string, InvoiceSummary> }>("/invoices", {
        status: status || undefined,
        search: search || undefined,
        page,
      })
      .then(setData)
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [status, search, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const markPaid = async (inv: InvoiceRow) => {
    if (!confirm(`¿Marcar ${inv.number} como PAGADA? Se reanudará la suscripción si estaba suspendida.`)) return;
    try {
      await api.post(`/invoices/${inv._id}/mark-paid`, { method: "transfer" });
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  const cancel = async (inv: InvoiceRow) => {
    if (!confirm(`¿Anular la factura ${inv.number}?`)) return;
    try {
      await api.post(`/invoices/${inv._id}/cancel`);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    }
  };

  const summary = data?.summary ?? {};

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Facturación automática</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Facturas</h1>
        </div>
        <a className="btn-ghost" href="/api/v1/stats/revenue" target="_blank" rel="noreferrer">
          Ver JSON de ingresos
        </a>
      </header>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard accent="green" label="Cobrado" value={money(summary.paid?.total ?? 0)} sub={`${summary.paid?.count ?? 0} facturas`} />
        <StatCard accent="amber" label="Pendiente" value={money(summary.pending?.total ?? 0)} sub={`${summary.pending?.count ?? 0} facturas`} />
        <StatCard accent="rose" label="Vencido" value={money(summary.overdue?.total ?? 0)} sub={`${summary.overdue?.count ?? 0} facturas`} />
        <StatCard accent="violet" label="Total facturado" value={money(Object.values(summary).reduce((a, s) => a + s.total, 0))} sub={`${Object.values(summary).reduce((a, s) => a + s.count, 0)} documentos`} />
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          className="input max-w-[220px] font-mono text-xs"
          placeholder="Buscar número FAC-2026-…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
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
      </div>

      {error && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}

      {!data ? (
        <Spinner />
      ) : data.items.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-4xl">🧾</p>
          <p className="mt-2 font-medium text-slate-300">No hay facturas</p>
          <p className="mt-1 text-sm text-slate-500">
            Se generan automáticamente el día de contratación de cada plan.
          </p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr>
                <th className="th">Número</th>
                <th className="th">Cliente</th>
                <th className="th">Aplicación</th>
                <th className="th">Emisión</th>
                <th className="th">Vence</th>
                <th className="th text-right">Total</th>
                <th className="th">Estado</th>
                <th className="th text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {data.items.map((inv) => (
                <tr key={inv._id} className="transition hover:bg-white/[0.02]">
                  <td className="td">
                    <Link to={`/invoices/${inv._id}`} className="font-mono text-xs font-medium text-white hover:text-cyan-300">
                      {inv.number}
                    </Link>
                    <p className="text-[11px] text-slate-600">{inv.planName}</p>
                  </td>
                  <td className="td">
                    <Link to={`/clients/${inv.clientId._id}`} className="text-slate-300 hover:text-cyan-300">
                      {inv.clientId.businessName}
                    </Link>
                  </td>
                  <td className="td text-slate-400">{inv.applicationId.name}</td>
                  <td className="td text-slate-400">{fmtDate(inv.issueDate)}</td>
                  <td className="td text-slate-400">{fmtDate(inv.dueDate)}</td>
                  <td className="td text-right font-medium text-white">{money(inv.total, inv.currency)}</td>
                  <td className="td"><StatusBadge status={inv.status} /></td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <a className="btn-ghost px-2.5 py-1 text-xs" href={`/api/v1/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer">
                        PDF
                      </a>
                      {inv.status !== "paid" && inv.status !== "cancelled" && (
                        <>
                          <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => void markPaid(inv)}>Pagada</button>
                          <button className="btn-danger px-2.5 py-1 text-xs" onClick={() => void cancel(inv)}>Anular</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.pages > 1 && (
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3">
              <p className="text-xs text-slate-500">Página {data.page} de {data.pages} · {data.total} facturas</p>
              <div className="flex gap-2">
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Anterior</button>
                <button className="btn-ghost px-3 py-1 text-xs" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Siguiente →</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<InvoiceRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payModal, setPayModal] = useState(false);
  const [method, setMethod] = useState("transfer");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get<{ invoice: InvoiceRow }>(`/invoices/${id}`)
      .then((d) => setInvoice(d.invoice))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, [id]);

  useEffect(load, [load]);

  if (error) return <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>;
  if (!invoice) return <Spinner />;

  const client = typeof invoice.clientId === "object" ? invoice.clientId : null;

  const markPaid = async () => {
    setBusy(true);
    try {
      await api.post(`/invoices/${invoice._id}/mark-paid`, { method });
      setPayModal(false);
      load();
    } catch (err) {
      alert(err instanceof HttpError ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/invoices" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">← Volver a facturas</Link>
          <h1 className="mt-1 font-mono text-3xl font-bold tracking-tight text-white">{invoice.number}</h1>
          <p className="mt-1 text-sm text-slate-500">{invoice.planName} · emitida {fmtDate(invoice.issueDate)}</p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge status={invoice.status} />
          <a className="btn-ghost" href={`/api/v1/invoices/${invoice._id}/pdf`} target="_blank" rel="noreferrer">
            ⬇ Descargar PDF
          </a>
          {invoice.status !== "paid" && invoice.status !== "cancelled" && (
            <button className="btn-primary" onClick={() => setPayModal(true)}>Marcar pagada</button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-400">Detalle</h2>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Concepto</th>
                <th className="th text-right">Cant.</th>
                <th className="th text-right">P. unitario</th>
                <th className="th text-right">Importe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {invoice.items.map((it, i) => (
                <tr key={i}>
                  <td className="td text-slate-200">{it.description}</td>
                  <td className="td text-right">{it.quantity}</td>
                  <td className="td text-right">{money(it.unitPrice, invoice.currency)}</td>
                  <td className="td text-right font-medium text-white">{money(it.amount, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="td text-right text-slate-500">Subtotal</td>
                <td className="td text-right text-slate-300">{money(invoice.subtotal, invoice.currency)}</td>
              </tr>
              <tr>
                <td colSpan={3} className="td text-right text-slate-500">Impuesto ({invoice.taxRate}%)</td>
                <td className="td text-right text-slate-300">{money(invoice.tax, invoice.currency)}</td>
              </tr>
              <tr className="border-t border-white/10">
                <td colSpan={3} className="td text-right font-semibold text-white">Total</td>
                <td className="td text-right text-lg font-bold text-cyan-300">{money(invoice.total, invoice.currency)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="space-y-4">
          <div className="card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-400">Cliente</h2>
            {client && (
              <dl className="space-y-2.5 text-sm">
                <div><dt className="text-[11px] uppercase text-slate-600">Razón social</dt><dd className="text-slate-200">{client.businessName}</dd></div>
                <div><dt className="text-[11px] uppercase text-slate-600">RUC / Cédula</dt><dd className="font-mono text-slate-300">{client.rucOrCedula}</dd></div>
                <div><dt className="text-[11px] uppercase text-slate-600">Período</dt><dd className="text-slate-300">{fmtDate(invoice.periodStart)} → {fmtDate(invoice.periodEnd)}</dd></div>
                <div><dt className="text-[11px] uppercase text-slate-600">Vencimiento</dt><dd className="text-slate-300">{fmtDate(invoice.dueDate)}</dd></div>
                {invoice.paidAt && <div><dt className="text-[11px] uppercase text-slate-600">Pagada</dt><dd className="text-emerald-300">{fmtDateTime(invoice.paidAt)} ({invoice.paymentMethod})</dd></div>}
              </dl>
            )}
          </div>
        </div>
      </div>

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Registrar pago">
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            Al confirmar, si la suscripción estaba en gracia o suspendida, se <strong>reanudará automáticamente</strong>.
          </div>
          <div>
            <label className="label">Método de pago</label>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="transfer">Transferencia</option>
              <option value="cash">Efectivo</option>
              <option value="card">Tarjeta</option>
              <option value="deposit">Depósito</option>
              <option value="other">Otro</option>
            </select>
          </div>
          <div className="flex justify-end gap-3">
            <button className="btn-ghost" onClick={() => setPayModal(false)}>Cancelar</button>
            <button className="btn-primary" disabled={busy} onClick={() => void markPaid()}>
              {busy ? "Procesando…" : `Confirmar pago de ${money(invoice.total, invoice.currency)}`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
