import { useEffect, useState, type FormEvent } from "react";
import { api, HttpError } from "../lib/api";
import type { Settings } from "../types";
import { Spinner } from "../components/ui";
import { useAuth } from "../context/AuthContext";

export function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const [pwd, setPwd] = useState({ currentPassword: "", newPassword: "" });
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ settings: Settings }>("/settings")
      .then((d) => setSettings(d.settings))
      .catch((err) => setError(err instanceof HttpError ? err.message : "Error"));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const d = await api.put<{ settings: Settings }>("/settings", settings);
      setSettings(d.settings);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof HttpError ? err.message : "Error guardando");
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    try {
      await api.put("/auth/password", pwd);
      setPwd({ currentPassword: "", newPassword: "" });
      setPwdMsg("✓ Contraseña actualizada");
    } catch (err) {
      setPwdMsg(err instanceof HttpError ? `✕ ${err.message}` : "Error");
    }
  };

  if (!settings) return <Spinner />;

  const set = (k: keyof Settings) => (e: { target: { value: string } }) =>
    setSettings((s) => (s ? { ...s, [k]: e.target.value } : s));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Configuración</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Ajustes</h1>
      </header>

      {error && <div className="card border-rose-500/30 p-4 text-sm text-rose-300">{error}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={save} className="card space-y-4 p-6 lg:col-span-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Datos de la empresa</h2>
            <p className="text-xs text-slate-500">Aparecen en el encabezado de cada factura PDF.</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Razón social *</label>
              <input className="input" value={settings.companyName} onChange={set("companyName")} required />
            </div>
            <div>
              <label className="label">RUC emisor</label>
              <input className="input font-mono" value={settings.companyRuc} onChange={set("companyRuc")} placeholder="1790012345001" />
            </div>
            <div>
              <label className="label">Moneda</label>
              <input className="input font-mono uppercase" value={settings.currency} onChange={set("currency")} maxLength={3} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Dirección</label>
              <input className="input" value={settings.companyAddress} onChange={set("companyAddress")} />
            </div>
          </div>

          <div className="border-t border-white/[0.06] pt-4">
            <h2 className="text-sm font-semibold text-white">Facturación</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="label">Prefijo de factura</label>
              <input className="input font-mono uppercase" value={settings.invoicePrefix} onChange={set("invoicePrefix")} />
              <p className="mt-1 text-[11px] text-slate-600">Ej: FAC → FAC-2026-0001</p>
            </div>
            <div>
              <label className="label">Impuesto %</label>
              <input type="number" step="0.1" min="0" max="100" className="input"
                value={settings.invoiceTaxRate}
                onChange={(e) => setSettings({ ...settings, invoiceTaxRate: Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Días para vencer</label>
              <input type="number" min="0" max="60" className="input"
                value={settings.invoiceDueDays}
                onChange={(e) => setSettings({ ...settings, invoiceDueDays: Number(e.target.value) })} />
              <p className="mt-1 text-[11px] text-slate-600">Tras vencer + gracia del plan → corte.</p>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Guardando…" : saved ? "✓ Guardado" : "Guardar ajustes"}
            </button>
          </div>
        </form>

        <div className="space-y-4">
          <form onSubmit={changePassword} className="card space-y-4 p-6">
            <div>
              <h2 className="text-sm font-semibold text-white">Seguridad</h2>
              <p className="text-xs text-slate-500">Sesión de {user?.email}</p>
            </div>
            {pwdMsg && (
              <div className={`rounded-lg border px-3 py-2 text-xs ${
                pwdMsg.startsWith("✓") ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-rose-500/30 bg-rose-500/10 text-rose-300"
              }`}>
                {pwdMsg}
              </div>
            )}
            <div>
              <label className="label">Contraseña actual</label>
              <input type="password" className="input" value={pwd.currentPassword} onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })} required />
            </div>
            <div>
              <label className="label">Nueva contraseña</label>
              <input type="password" className="input" minLength={8} value={pwd.newPassword} onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })} required />
              <p className="mt-1 text-[11px] text-slate-600">Mínimo 8 caracteres. Hashed con bcrypt (12 rounds).</p>
            </div>
            <button className="btn-ghost w-full" type="submit">Cambiar contraseña</button>
          </form>

          <div className="card p-6">
            <h2 className="mb-3 text-sm font-semibold text-white">Flujo de corte automático</h2>
            <ol className="space-y-3 text-xs text-slate-400">
              <li className="flex gap-2"><span className="text-cyan-400 font-mono">1.</span> Se genera la factura el día de contratación.</li>
              <li className="flex gap-2"><span className="text-amber-400 font-mono">2.</span> Al vencer → suscripción en <strong className="text-amber-300">gracia</strong> (webhook de aviso).</li>
              <li className="flex gap-2"><span className="text-rose-400 font-mono">3.</span> Expira la gracia del plan → <strong className="text-rose-300">suspensión</strong> y corte notificado a la app.</li>
              <li className="flex gap-2"><span className="text-emerald-400 font-mono">4.</span> Pago confirmado → <strong className="text-emerald-300">reanudación</strong> automática.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
