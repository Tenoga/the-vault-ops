import { useState, useCallback, useEffect } from "react";

// ─── Paleta de marca (igual que Consultas) ──────────────────────────────────────
const C = {
  bg: "#0E151D", panel: "#0E1D2B", panel2: "#122F43",
  line: "#24445D", lineSoft: "#24445D50",
  gold: "#B08343", goldDim: "#8F672E", text: "#e8d5b7", sub: "#5C84A0",
  green: "#5CB85C", red: "#fca5a5",
};

// ─── Tipos (reflejan /db/cierre) ────────────────────────────────────────────────
interface ConsCol { nombre: string; tipo: string; comision_pct: number; comision_a_tienda: boolean }
interface Liq { valor: number; comision: number; pago: number }
interface Fila {
  pedido: string; fecha: string | null; total_cliente: number; total_recibido: number;
  descuento?: number;
  metodo_pago: string | null; es_mercadopago: boolean; comision_mercadopago: number;
  envio_cobrado: number; costo_envio: number; excedente_envio: number;
  por_consignatario: Record<string, Liq>; ingreso_tienda: number;
}
interface Totales {
  total_cliente: number; envio_cobrado: number; costo_envio: number; excedente_envio: number;
  comision_mercadopago: number; total_recibido: number; ingreso_tienda: number;
  pago_mercadopago: number; pago_nequi: number; pago_otros: number; descuentos?: number;
  por_consignatario: Record<string, Liq>;
}
interface PagoPersona { nombre: string; pago_cartas: number; dividendo: number; gastos_fijos: number; total: number }
interface Cierre {
  status: string; message?: string; mes: string; n_pedidos: number; sin_alistar: number;
  anulados?: number;
  consignatarios: ConsCol[]; filas: Fila[]; totales: Totales;
  pagos_por_persona?: PagoPersona[];
  config: { comision_mercadopago_pct: number; comision_mercadopago_base?: number; metodos_sin_tarifa: string[] };
}
interface Config {
  parametros: Record<string, { valor: string; descripcion: string }>;
  envio_tarifas: { metodo: string; costo_transportadora: number | null; descripcion: string | null }[];
  consignatarios: { id: number; nombre: string; tipo: string; comision_pct: number; comision_a_tienda: boolean; activo: boolean; orden: number }[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const cop0 = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
function money(v: number | null | undefined, cero = "—") {
  if (v == null || v === 0) return cero;
  return cop0.format(v);
}
function fechaCorta(iso: string | null) {
  if (!iso) return "—";
  try { return new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "short" }).format(new Date(iso)); }
  catch { return iso; }
}
function addMonth(mes: string, delta: number): string {
  const [y, m] = mes.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function defaultMes(): string {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); // mes anterior (el que se cierra)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function mesLabel(mes: string): string {
  const [y, m] = mes.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: C.sub, textTransform: "uppercase", letterSpacing: 1.5, fontFamily: "'Philosopher', serif" };
const th: React.CSSProperties = { ...label, textAlign: "right", padding: "7px 10px", borderBottom: `1px solid ${C.line}`, whiteSpace: "nowrap" };
const thL: React.CSSProperties = { ...th, textAlign: "left" };
const td: React.CSSProperties = { padding: "6px 10px", fontSize: 13, color: C.text, borderBottom: `1px solid ${C.lineSoft}`, fontFamily: "'Literata', serif", textAlign: "right", whiteSpace: "nowrap" };
const tdL: React.CSSProperties = { ...td, textAlign: "left" };
const inp: React.CSSProperties = { padding: "7px 10px", borderRadius: 7, background: C.panel2, border: `1px solid ${C.line}`, color: C.text, fontFamily: "'Literata', serif", fontSize: 13, width: 110 };
const btn: React.CSSProperties = { padding: "9px 18px", borderRadius: 8, background: C.goldDim, color: C.text, border: `1px solid ${C.goldDim}`, fontWeight: 700, cursor: "pointer", fontFamily: "'Philosopher', serif", fontSize: 13 };
const btnGhost: React.CSSProperties = { ...btn, background: C.panel2, border: `1px solid ${C.line}`, color: C.sub };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 16 }}>
      <h3 style={{ ...label, margin: "0 0 10px" }}>{title}</h3>
      {children}
    </div>
  );
}
const tipoColor = (t: string) => t === "propio" ? C.gold : t === "socio" ? C.sub : "#9BC1D9";

// ═══════════════════════════════════════════════════════════════════════════════
// EDITOR DE PARÁMETROS
// ═══════════════════════════════════════════════════════════════════════════════
function ConfigEditor({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/db?resource=cierre-config");
        const d = await res.json().catch(() => null);
        if (!res.ok) throw new Error(d?.error ?? `Error ${res.status}`);
        setCfg(d);
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  const setParam = (clave: string, v: string) =>
    setCfg((c) => c && ({ ...c, parametros: { ...c.parametros, [clave]: { ...(c.parametros[clave] ?? { descripcion: "" }), valor: v } } }));
  const setMP = (v: string) => setParam("comision_mercadopago_pct", v);
  const setTarifa = (metodo: string, v: string) =>
    setCfg((c) => c && ({ ...c, envio_tarifas: c.envio_tarifas.map((t) => t.metodo === metodo ? { ...t, costo_transportadora: v === "" ? null : Number(v) } : t) }));
  const setCons = (id: number, campo: string, v: any) =>
    setCfg((c) => c && ({ ...c, consignatarios: c.consignatarios.map((x) => x.id === id ? { ...x, [campo]: v } : x) }));

  const guardar = async () => {
    if (!cfg) return;
    setSaving(true); setError(null);
    try {
      const payload = {
        parametros: {
          comision_mercadopago_pct: cfg.parametros.comision_mercadopago_pct?.valor ?? "0.09",
          comision_mercadopago_base: cfg.parametros.comision_mercadopago_base?.valor ?? "0",
        },
        envio_tarifas: cfg.envio_tarifas.map((t) => ({ metodo: t.metodo, costo_transportadora: t.costo_transportadora })),
        consignatarios: cfg.consignatarios.map((x) => ({ id: x.id, tipo: x.tipo, comision_pct: x.comision_pct, comision_a_tienda: x.comision_a_tienda, activo: x.activo })),
      };
      const res = await fetch("/api/db", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource: "cierre-config", payload }) });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? `Error ${res.status}`);
      onSaved();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.gold}55`, borderRadius: 12, padding: 18, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ fontFamily: "'Philosopher', serif", color: C.gold, margin: 0, fontSize: 18 }}>Parámetros del cierre</h2>
        <button onClick={onClose} style={btnGhost}>Cerrar</button>
      </div>
      {error && <p style={{ color: C.red, margin: 0 }}>{error}</p>}
      {!cfg ? <p style={{ color: C.sub }}>Cargando…</p> : (
        <>
          <div>
            <h3 style={{ ...label, margin: "0 0 8px" }}>Comisión Mercado Pago</h3>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 10px", alignItems: "center", maxWidth: 560 }}>
              <span style={{ color: C.text, fontSize: 13 }}>Porcentaje</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input style={{ ...inp, width: 90 }} type="number" step="0.001" value={cfg.parametros.comision_mercadopago_pct?.valor ?? ""} onChange={(e) => setMP(e.target.value)} />
                <span style={{ color: C.sub, fontSize: 12 }}>fracción (0.09 = 9%)</span>
              </div>
              <span style={{ color: C.text, fontSize: 13 }}>Base fija por transacción</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input style={{ ...inp, width: 110 }} type="number" step="100" value={cfg.parametros.comision_mercadopago_base?.valor ?? "0"} onChange={(e) => setParam("comision_mercadopago_base", e.target.value)} />
                <span style={{ color: C.sub, fontSize: 12 }}>COP por pedido pagado con MP</span>
              </div>
            </div>
            <p style={{ color: C.sub, fontSize: 12, margin: "8px 0 0" }}>
              Comisión por pedido MP = total × porcentaje + base. Solo aplica a pedidos pagados por Mercado Pago. (Tasa efectiva real de nov: ~9%.)
            </p>
          </div>

          <div>
            <h3 style={{ ...label, margin: "0 0 8px" }}>Costo de envío por método (lo que paga la tienda al transportador)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", maxWidth: 480 }}>
              {cfg.envio_tarifas.map((t) => (
                <div key={t.metodo} style={{ display: "contents" }}>
                  <span style={{ color: C.text, fontSize: 13, alignSelf: "center" }}>{t.metodo}</span>
                  <input style={inp} type="number" placeholder="sin configurar" value={t.costo_transportadora ?? ""} onChange={(e) => setTarifa(t.metodo, e.target.value)} />
                </div>
              ))}
            </div>
            <p style={{ color: C.sub, fontSize: 12, margin: "8px 0 0" }}>Sin configurar → el excedente de envío se asume 0 (conservador).</p>
          </div>

          <div>
            <h3 style={{ ...label, margin: "0 0 8px" }}>Consignatarios y comisiones</h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", minWidth: 560 }}>
                <thead><tr>
                  <th style={thL}>Consignatario</th><th style={thL}>Tipo</th><th style={th}>Comisión %</th>
                  <th style={{ ...th, textAlign: "center" }}>Suma a tienda</th><th style={{ ...th, textAlign: "center" }}>Activo</th>
                </tr></thead>
                <tbody>
                  {cfg.consignatarios.sort((a, b) => a.orden - b.orden).map((x) => (
                    <tr key={x.id}>
                      <td style={tdL}><b style={{ color: tipoColor(x.tipo) }}>{x.nombre}</b></td>
                      <td style={tdL}>
                        <select value={x.tipo} onChange={(e) => setCons(x.id, "tipo", e.target.value)} style={{ ...inp, width: 110 }}>
                          <option value="propio">propio</option><option value="socio">socio</option><option value="externo">externo</option>
                        </select>
                      </td>
                      <td style={td}>
                        <input style={{ ...inp, width: 70 }} type="number" step="1" value={Math.round((x.comision_pct ?? 0) * 100)}
                          onChange={(e) => setCons(x.id, "comision_pct", Number(e.target.value) / 100)} disabled={x.tipo === "propio"} />
                      </td>
                      <td style={{ ...td, textAlign: "center" }}>
                        <input type="checkbox" checked={x.comision_a_tienda} onChange={(e) => setCons(x.id, "comision_a_tienda", e.target.checked)} disabled={x.tipo === "propio"} />
                      </td>
                      <td style={{ ...td, textAlign: "center" }}>
                        <input type="checkbox" checked={x.activo} onChange={(e) => setCons(x.id, "activo", e.target.checked)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ color: C.sub, fontSize: 12, margin: "8px 0 0" }}>
              <b style={{ color: C.gold }}>propio</b> = The Vault (su valor va 100% a la tienda, sin pago). <b>socio</b> = comisión baja. <b>externo</b> = consignación.
              «Suma a tienda» = si su comisión cuenta como ingreso de la tienda (la de Felipe no, en el Excel).
            </p>
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={guardar} disabled={saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>{saving ? "Guardando…" : "Guardar parámetros"}</button>
            <button onClick={onClose} style={btnGhost}>Cancelar</button>
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CUADRE DE CUENTAS Y GASTOS DEL MES (cols AD/AE del Excel)
// ═══════════════════════════════════════════════════════════════════════════════
interface Mov { id?: number; concepto: string; valor: number | string; destinatario?: string; key: number }
const CUENTAS_UI = [
  { k: "mercadopago", titulo: "MercadoPago", saldoLabel: "Saldo final de la cuenta", ingreso: true },
  { k: "nequi", titulo: "Nequi / QR", saldoLabel: "Saldo final de la cuenta", ingreso: true },
  { k: "socios", titulo: "Gastos fijos a socios", saldoLabel: "Total a devolver", ingreso: false },
];

function GastosMes({ mes, data, onSaved }: { mes: string; data: Cierre; onSaved?: () => void }) {
  const [rows, setRows] = useState<Record<string, Mov[]>>({ mercadopago: [], nequi: [], socios: [] });
  const personas = (data.consignatarios ?? []).map((c) => c.nombre);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true); setError(null); setMsg(null);
      try {
        const res = await fetch(`/api/db?resource=cierre-movimientos&mes=${mes}`);
        const d = await res.json().catch(() => null);
        if (!res.ok) throw new Error(d?.error ?? `Error ${res.status}`);
        const m = d.movimientos ?? {};
        let k = 1;
        const mk = (arr: any[]) => (arr ?? []).map((x: any) => ({ id: x.id, concepto: x.concepto ?? "", valor: x.valor ?? 0, destinatario: x.destinatario ?? "", key: k++ }));
        if (vivo) setRows({ mercadopago: mk(m.mercadopago), nequi: mk(m.nequi), socios: mk(m.socios) });
      } catch (e: any) { if (vivo) setError(e.message); }
      finally { if (vivo) setLoading(false); }
    })();
    return () => { vivo = false; };
  }, [mes]);

  const add = (c: string) => setRows((r) => ({ ...r, [c]: [...r[c], { concepto: "", valor: "", key: Date.now() + Math.random() }] }));
  const upd = (c: string, key: number, campo: "concepto" | "valor" | "destinatario", v: string) =>
    setRows((r) => ({ ...r, [c]: r[c].map((x) => (x.key === key ? { ...x, [campo]: v } : x)) }));
  const del = (c: string, key: number) => setRows((r) => ({ ...r, [c]: r[c].filter((x) => x.key !== key) }));
  const saldo = (c: string) => rows[c].reduce((a, x) => a + (Number(x.valor) || 0), 0);

  const guardar = async () => {
    setSaving(true); setError(null); setMsg(null);
    try {
      const movimientos: any[] = [];
      (["mercadopago", "nequi", "socios"] as const).forEach((c) =>
        rows[c].forEach((x, i) => movimientos.push({ cuenta: c, concepto: x.concepto, valor: Number(x.valor) || 0, destinatario: c === "socios" ? (x.destinatario || null) : null, orden: i })));
      const res = await fetch("/api/db", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource: "cierre-movimientos", mes, payload: { movimientos, cuentas: ["mercadopago", "nequi", "socios"] } }) });
      const d = await res.json().catch(() => null);
      if (!res.ok || d?.status === "error") throw new Error(d?.error ?? d?.message ?? `Error ${res.status}`);
      setMsg("Guardado ✓"); onSaved?.();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const refIngreso: Record<string, number> = {
    mercadopago: Math.round((data.totales.pago_mercadopago || 0) - (data.totales.comision_mercadopago || 0)),
    nequi: Math.round(data.totales.pago_nequi || 0),
  };

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ ...label, margin: 0 }}>Cuadre de cuentas y gastos — {mesLabel(mes)}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {msg && <span style={{ color: C.green, fontSize: 13 }}>{msg}</span>}
          {error && <span style={{ color: C.red, fontSize: 13 }}>{error}</span>}
          <button onClick={guardar} disabled={saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>{saving ? "Guardando…" : "Guardar cuadre"}</button>
        </div>
      </div>
      <p style={{ color: C.sub, fontSize: 12, margin: 0 }}>
        Poné el saldo del mes anterior, lo que entró y cada gasto (<b style={{ color: C.red }}>gastos en negativo</b>). El saldo final debe cuadrar con lo que hay en la cuenta real. En <b>gastos fijos a socios</b>, indicá a quién se le devuelve.
      </p>
      <datalist id="personas-cierre">{personas.map((n) => <option key={n} value={n} />)}</datalist>

      {loading ? <p style={{ color: C.sub }}>Cargando…</p> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
          {CUENTAS_UI.map((meta) => (
            <div key={meta.k} style={{ border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <h4 style={{ fontFamily: "'Philosopher', serif", color: C.gold, margin: 0, fontSize: 15 }}>{meta.titulo}</h4>
                {meta.ingreso && <span style={{ color: C.sub, fontSize: 11 }}>neto cierre: {money(refIngreso[meta.k])}</span>}
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <tbody>
                  {rows[meta.k].map((x) => (
                    <tr key={x.key}>
                      <td style={{ padding: "2px 4px 2px 0" }}>
                        <input value={x.concepto} onChange={(e) => upd(meta.k, x.key, "concepto", e.target.value)} placeholder="concepto"
                          style={{ ...inp, width: "100%", padding: "6px 8px" }} />
                      </td>
                      {meta.k === "socios" && (
                        <td style={{ padding: "2px 2px", width: 116 }}>
                          <input list="personas-cierre" value={x.destinatario ?? ""} onChange={(e) => upd(meta.k, x.key, "destinatario", e.target.value)} placeholder="¿a quién?"
                            style={{ ...inp, width: 106, padding: "6px 8px" }} />
                        </td>
                      )}
                      <td style={{ padding: "2px 2px", width: 108 }}>
                        <input type="number" value={x.valor} onChange={(e) => upd(meta.k, x.key, "valor", e.target.value)} placeholder="0"
                          style={{ ...inp, width: 98, padding: "6px 8px", textAlign: "right", color: Number(x.valor) < 0 ? C.red : C.text }} />
                      </td>
                      <td style={{ width: 26 }}>
                        <button onClick={() => del(meta.k, x.key)} title="Eliminar" aria-label="Eliminar"
                          style={{ background: "transparent", border: "none", color: C.sub, cursor: "pointer", fontSize: 16, lineHeight: 1 }}>×</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button onClick={() => add(meta.k)} style={{ ...btnGhost, alignSelf: "flex-start", padding: "5px 12px", fontSize: 12 }}>+ agregar concepto</button>
              <div style={{ display: "flex", justifyContent: "space-between", borderTop: `1px solid ${C.line}`, paddingTop: 8 }}>
                <span style={{ ...label, margin: 0 }}>{meta.saldoLabel}</span>
                <span style={{ color: saldo(meta.k) < 0 ? C.red : C.green, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{cop0.format(Math.round(saldo(meta.k)))}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DIVIDENDOS / RETIRO DE SOCIOS (20% del NETO, 10% c/u, editable y guardado)
// ═══════════════════════════════════════════════════════════════════════════════
function DividendosSocios({ mes, data, onSaved }: { mes: string; data: Cierre; onSaved?: () => void }) {
  const [socios, setSocios] = useState<Mov[]>([]);
  const [gastosMes, setGastosMes] = useState(0); // suma de valores negativos del cuadre (≤0)
  const [pct, setPct] = useState(20);
  const [baseManual, setBaseManual] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true); setError(null); setMsg(null); setBaseManual(null);
      try {
        const res = await fetch(`/api/db?resource=cierre-movimientos&mes=${mes}`);
        const d = await res.json().catch(() => null);
        if (!res.ok) throw new Error(d?.error ?? `Error ${res.status}`);
        const m = d.movimientos ?? {};
        let g = 0;
        for (const c of ["mercadopago", "nequi", "socios"])
          for (const x of (m[c] ?? [])) { const v = Number(x.valor) || 0; if (v < 0) g += v; }
        let k = 1;
        const div = (m.dividendos ?? []).map((x: any) => ({ concepto: x.concepto ?? "", valor: x.valor ?? 0, key: k++ }));
        if (vivo) { setGastosMes(g); setSocios(div.length ? div : [{ concepto: "Mateo", valor: "", key: 1 }, { concepto: "Felipe", valor: "", key: 2 }]); }
      } catch (e: any) { if (vivo) setError(e.message); }
      finally { if (vivo) setLoading(false); }
    })();
    return () => { vivo = false; };
  }, [mes]);

  const ingreso = data.totales.ingreso_tienda || 0;
  const baseNetoCalc = Math.round(ingreso + gastosMes); // gastosMes es ≤0
  const base = baseManual != null ? baseManual : baseNetoCalc;
  const sugeridoTotal = Math.round(base * (pct / 100));
  const totalRepartir = socios.reduce((a, x) => a + (Number(x.valor) || 0), 0);

  const aplicarSugerido = () => {
    const porSocio = socios.length ? Math.round(sugeridoTotal / socios.length) : 0;
    setSocios(socios.map((x) => ({ ...x, valor: porSocio })));
  };
  const upd = (key: number, campo: "concepto" | "valor", v: string) => setSocios(socios.map((x) => (x.key === key ? { ...x, [campo]: v } : x)));
  const add = () => setSocios([...socios, { concepto: "", valor: "", key: Date.now() + Math.random() }]);
  const del = (key: number) => setSocios(socios.filter((x) => x.key !== key));

  const guardar = async () => {
    setSaving(true); setError(null); setMsg(null);
    try {
      const movimientos = socios.map((x, i) => ({ cuenta: "dividendos", concepto: x.concepto, valor: Number(x.valor) || 0, orden: i }));
      const res = await fetch("/api/db", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource: "cierre-movimientos", mes, payload: { movimientos, cuentas: ["dividendos"] } }) });
      const d = await res.json().catch(() => null);
      if (!res.ok || d?.status === "error") throw new Error(d?.error ?? d?.message ?? `Error ${res.status}`);
      setMsg("Guardado ✓"); onSaved?.();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.gold}40`, borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ ...label, margin: 0 }}>Dividendos / retiro de socios — {mesLabel(mes)}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {msg && <span style={{ color: C.green, fontSize: 13 }}>{msg}</span>}
          {error && <span style={{ color: C.red, fontSize: 13 }}>{error}</span>}
          <button onClick={guardar} disabled={saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>{saving ? "Guardando…" : "Guardar dividendos"}</button>
        </div>
      </div>

      {loading ? <p style={{ color: C.sub }}>Cargando…</p> : (
        <>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
            <span style={{ color: C.sub }}>Ingreso tienda <b style={{ color: C.text }}>{money(ingreso)}</b></span>
            <span style={{ color: C.sub }}>− Gastos del mes <b style={{ color: C.red }}>{cop0.format(Math.round(-gastosMes))}</b></span>
            <span style={{ color: C.sub }}>= Base neta</span>
            <input type="number" value={base} onChange={(e) => setBaseManual(e.target.value === "" ? 0 : Number(e.target.value))} style={{ ...inp, width: 130, color: C.green, fontWeight: 700 }} />
            {baseManual != null && <button onClick={() => setBaseManual(null)} style={{ ...btnGhost, padding: "4px 10px", fontSize: 12 }}>auto</button>}
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
            <span style={{ color: C.sub }}>% a repartir</span>
            <input type="number" value={pct} onChange={(e) => setPct(Number(e.target.value) || 0)} style={{ ...inp, width: 70 }} />
            <span style={{ color: C.sub }}>Sugerido <b style={{ color: C.gold }}>{money(sugeridoTotal)}</b> ({money(Math.round(sugeridoTotal / Math.max(socios.length, 1)))} c/u)</span>
            <button onClick={aplicarSugerido} style={{ ...btnGhost, padding: "5px 12px", fontSize: 12 }}>Aplicar sugerido</button>
          </div>
          <p style={{ color: C.sub, fontSize: 12, margin: 0 }}>El sugerido sale del <b>neto</b> (ingreso de la tienda − gastos del mes), no del bruto. Editá cada monto si este mes repartís distinto.</p>

          <table style={{ width: "100%", maxWidth: 440, borderCollapse: "collapse" }}>
            <tbody>
              {socios.map((x) => (
                <tr key={x.key}>
                  <td style={{ padding: "2px 4px 2px 0" }}><input value={x.concepto} onChange={(e) => upd(x.key, "concepto", e.target.value)} placeholder="socio" style={{ ...inp, width: "100%", padding: "6px 8px" }} /></td>
                  <td style={{ padding: "2px 2px", width: 130 }}><input type="number" value={x.valor} onChange={(e) => upd(x.key, "valor", e.target.value)} placeholder="0" style={{ ...inp, width: 120, padding: "6px 8px", textAlign: "right", color: C.gold }} /></td>
                  <td style={{ width: 26 }}><button onClick={() => del(x.key)} aria-label="Eliminar" style={{ background: "transparent", border: "none", color: C.sub, cursor: "pointer", fontSize: 16, lineHeight: 1 }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <button onClick={add} style={{ ...btnGhost, padding: "5px 12px", fontSize: 12 }}>+ socio</button>
            <span style={{ ...label, margin: 0 }}>Total a repartir</span>
            <span style={{ color: C.gold, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{cop0.format(Math.round(totalRepartir))}</span>
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PÁGINA
// ═══════════════════════════════════════════════════════════════════════════════
export default function CierrePage() {
  const [mes, setMes] = useState<string>(defaultMes());
  const [data, setData] = useState<Cierre | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCfg, setShowCfg] = useState(false);

  const cargar = useCallback(async (m: string) => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/db?resource=cierre&mes=${m}`);
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? `Error ${res.status}`);
      if (d?.status !== "success") throw new Error(d?.message ?? "No se pudo calcular el cierre");
      setData(d);
    } catch (e: any) { setError(e.message); setData(null); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(mes); }, [mes, cargar]);

  const cols = data?.consignatarios ?? [];
  const kpi = (v: string, t: string, color = C.gold) => (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <span style={{ fontFamily: "'Philosopher', serif", fontSize: 21, fontWeight: 700, color }}>{v}</span>
      <span style={label}>{t}</span>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'Literata', Georgia, serif", padding: 20 }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Encabezado */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontFamily: "'Philosopher', serif", color: C.text, margin: 0, fontSize: 26 }}>Cierre de mes</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button onClick={() => setMes((m) => addMonth(m, -1))} style={btnGhost}>←</button>
            <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)}
              style={{ ...inp, width: 150, textAlign: "center" }} />
            <button onClick={() => setMes((m) => addMonth(m, 1))} style={btnGhost}>→</button>
            <button onClick={() => setShowCfg((s) => !s)} style={btn}>⚙ Parámetros</button>
          </div>
        </div>

        <div style={{ color: C.sub, fontSize: 13, marginTop: -8 }}>
          Ventas de <b style={{ color: C.gold }}>{mesLabel(mes)}</b> (por fecha de venta).
          <span style={{ opacity: 0.8 }}> En el Excel esto se llamaba el cierre de «{mesLabel(addMonth(mes, 1))}».</span>
        </div>

        {showCfg && <ConfigEditor onClose={() => setShowCfg(false)} onSaved={() => { setShowCfg(false); cargar(mes); }} />}

        {error && <p style={{ color: C.red }}>{error}</p>}
        {loading ? <p style={{ color: C.sub }}>Calculando…</p> : data && (
          <>
            {/* KPIs */}
            <div style={{ display: "flex", gap: 28, flexWrap: "wrap", padding: "14px 18px", background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12 }}>
              {kpi(money(data.totales.ingreso_tienda), "Ingreso tienda", C.green)}
              {kpi(money(data.totales.total_cliente), "Venta bruta")}
              {(data.totales.descuentos ?? 0) > 0 && kpi(money(data.totales.descuentos), "Descuentos", C.red)}
              {kpi(money(data.totales.pago_nequi), "Pagado Nequi/QR", C.sub)}
              {kpi(money(data.totales.pago_mercadopago), "Pagado MercadoPago", C.sub)}
              {kpi(money(data.totales.comision_mercadopago), "Comisión MercadoPago", C.red)}
              {kpi(money(data.totales.excedente_envio), "Excedente envío")}
              {kpi(String(data.n_pedidos), "Pedidos")}
            </div>

            {data.config.metodos_sin_tarifa.length > 0 && (
              <div style={{ background: "#2a1e0a", border: `1px solid ${C.gold}55`, borderRadius: 10, padding: "10px 14px", fontSize: 13, color: C.text }}>
                ⚠ Falta el costo de envío de: <b>{data.config.metodos_sin_tarifa.join(", ")}</b>. Mientras tanto su excedente se asume 0.
                <button onClick={() => setShowCfg(true)} style={{ ...btnGhost, marginLeft: 10, padding: "4px 12px" }}>Configurar</button>
              </div>
            )}

            {/* Liquidación por consignatario */}
            <Card title="A pagar a cada consignatario">
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {cols.map((c) => {
                  const liq = data.totales.por_consignatario[c.nombre] ?? { valor: 0, comision: 0, pago: 0 };
                  return (
                    <div key={c.nombre} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 10, padding: "10px 14px", minWidth: 150 }}>
                      <div style={{ color: tipoColor(c.tipo), fontWeight: 700, fontSize: 14, fontFamily: "'Philosopher', serif" }}>
                        {c.nombre} {c.tipo !== "propio" && <span style={{ color: C.sub, fontSize: 11 }}>· {Math.round(c.comision_pct * 100)}%</span>}
                      </div>
                      {c.tipo === "propio" ? (
                        <div style={{ color: C.sub, fontSize: 12, marginTop: 4 }}>Stock propio · {money(liq.valor)}</div>
                      ) : (
                        <>
                          <div style={{ color: C.gold, fontWeight: 700, fontSize: 18, marginTop: 2 }}>{money(liq.pago)}</div>
                          <div style={{ color: C.sub, fontSize: 11 }}>vendió {money(liq.valor)} · comisión {money(liq.comision)}</div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Tabla al detalle */}
            <div style={{ overflowX: "auto", background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12 }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 900 }}>
                <thead>
                  <tr>
                    <th style={thL}>Pedido</th><th style={thL}>Fecha</th><th style={th}>Total</th>
                    <th style={th}>Desc.</th><th style={th}>Com. MP</th><th style={th}>Envío cob.</th><th style={th}>Costo env.</th><th style={th}>Excedente</th>
                    {cols.map((c) => <th key={c.nombre} style={{ ...th, color: tipoColor(c.tipo) }}>{c.nombre}</th>)}
                    <th style={{ ...th, color: C.green }}>Ingreso tienda</th>
                  </tr>
                </thead>
                <tbody>
                  {data.filas.map((f) => (
                    <tr key={f.pedido}>
                      <td style={{ ...tdL, fontWeight: 700, color: C.gold }}>{f.pedido}</td>
                      <td style={{ ...tdL, color: C.sub }}>{fechaCorta(f.fecha)}</td>
                      <td style={td}>{money(f.total_cliente)}</td>
                      <td style={{ ...td, color: C.red }}>{f.descuento ? money(f.descuento) : "—"}</td>
                      <td style={{ ...td, color: f.es_mercadopago ? C.red : C.sub }}>{f.es_mercadopago ? money(f.comision_mercadopago) : "—"}</td>
                      <td style={td}>{money(f.envio_cobrado)}</td>
                      <td style={td}>{money(f.costo_envio)}</td>
                      <td style={td}>{money(f.excedente_envio)}</td>
                      {cols.map((c) => <td key={c.nombre} style={td}>{money(f.por_consignatario[c.nombre]?.valor)}</td>)}
                      <td style={{ ...td, color: C.green, fontWeight: 700 }}>{money(f.ingreso_tienda)}</td>
                    </tr>
                  ))}
                  {/* Totales */}
                  <tr style={{ background: C.panel2 }}>
                    <td style={{ ...tdL, fontWeight: 700, color: C.text }} colSpan={2}>TOTALES ({data.n_pedidos})</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money(data.totales.total_cliente)}</td>
                    <td style={{ ...td, fontWeight: 700, color: C.red }}>{money(data.totales.descuentos)}</td>
                    <td style={{ ...td, fontWeight: 700, color: C.red }}>{money(data.totales.comision_mercadopago)}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money(data.totales.envio_cobrado)}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money(data.totales.costo_envio)}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money(data.totales.excedente_envio)}</td>
                    {cols.map((c) => <td key={c.nombre} style={{ ...td, fontWeight: 700 }}>{money(data.totales.por_consignatario[c.nombre]?.valor)}</td>)}
                    <td style={{ ...td, fontWeight: 700, color: C.green }}>{money(data.totales.ingreso_tienda)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {(data.sin_alistar > 0 || (data.anulados ?? 0) > 0) && (
              <p style={{ color: C.sub, fontSize: 12 }}>
                {data.sin_alistar > 0 && <>{data.sin_alistar} pedido(s) de este mes aún sin alistar (no entran al cierre todavía). </>}
                {(data.anulados ?? 0) > 0 && <>{data.anulados} pedido(s) anulado(s)/rechazado(s) excluido(s) del cierre.</>}
              </p>
            )}

            <GastosMes mes={mes} data={data} onSaved={() => cargar(mes)} />
            <DividendosSocios mes={mes} data={data} onSaved={() => cargar(mes)} />

            {(data.pagos_por_persona?.length ?? 0) > 0 && (
              <Card title="Total a pagar a cada proveedor / socio">
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", maxWidth: 680, borderCollapse: "collapse" }}>
                    <thead><tr>
                      <th style={thL}>Persona</th><th style={th}>Pago cartas</th><th style={th}>Dividendo</th><th style={th}>Gastos fijos</th><th style={{ ...th, color: C.gold }}>TOTAL</th>
                    </tr></thead>
                    <tbody>
                      {data.pagos_por_persona!.map((p) => (
                        <tr key={p.nombre}>
                          <td style={{ ...tdL, color: C.text, fontWeight: 700 }}>{p.nombre}</td>
                          <td style={td}>{money(p.pago_cartas)}</td>
                          <td style={td}>{money(p.dividendo)}</td>
                          <td style={td}>{money(p.gastos_fijos)}</td>
                          <td style={{ ...td, color: C.gold, fontWeight: 700 }}>{money(p.total)}</td>
                        </tr>
                      ))}
                      <tr style={{ background: C.panel2 }}>
                        <td style={{ ...tdL, fontWeight: 700 }}>TOTAL</td>
                        <td style={{ ...td, fontWeight: 700 }}>{money(data.pagos_por_persona!.reduce((a, p) => a + p.pago_cartas, 0))}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{money(data.pagos_por_persona!.reduce((a, p) => a + p.dividendo, 0))}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{money(data.pagos_por_persona!.reduce((a, p) => a + p.gastos_fijos, 0))}</td>
                        <td style={{ ...td, fontWeight: 700, color: C.gold }}>{money(data.pagos_por_persona!.reduce((a, p) => a + p.total, 0))}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p style={{ color: C.sub, fontSize: 12, margin: "8px 0 0" }}>
                  Lo que se le debe a cada uno: pago de sus cartas (consignación) + dividendo + reembolso de gastos fijos. Se actualiza al guardar el cuadre y los dividendos.
                </p>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
