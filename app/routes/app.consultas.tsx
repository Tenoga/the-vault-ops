import { useState, useCallback, useEffect } from "react";

// ─── Paleta de marca ──────────────────────────────────────────────────────────
// #0E1D2B azul · #B08343 bronce · #5C84A0 acento · fondo #0E151D
const C = {
  bg: "#0E151D", panel: "#0E1D2B", panel2: "#122F43",
  line: "#24445D", lineSoft: "#24445D50",
  gold: "#B08343", goldDim: "#8F672E", text: "#e8d5b7", sub: "#5C84A0",
};

// ─── Tipos (reflejan el JSON del backend /db) ───────────────────────────────────
interface Resumen {
  pedidos: number; clientes: number; notificaciones: number;
  fulfillments: number; reembolsos: number;
  ultimo_pedido: string | null; ultima_notificacion: string | null;
}
interface PedidoFila {
  order_name: string; order_number: number; cliente: string | null;
  financial_status: string | null; fulfillment_status: string | null;
  total: number | null; currency: string | null; is_pickup: boolean | null;
  alistado: boolean; cancelado: boolean; creado: string | null;
  n_notificaciones: number;
}
interface Noti {
  order_name?: string | null; tipo: string; telefono: string | null;
  enviada: string | null; message_id: string | null; estado: string | null;
  entregada: string | null; leida: string | null; fallida: string | null;
  error: string | null;
}
interface Asignacion {
  id: number; proveedor: string | null; titulo: string | null; sku: string | null;
  acabado: string | null; cantidad: number | null; precio_unitario: number | null;
  total: number | null; no_fisico: boolean | null;
}
interface Detalle {
  order: Record<string, any>;
  cliente: { nombre: string | null; telefono: string | null; email: string | null; direccion: any };
  items: { titulo: string | null; sku: string | null; cantidad: number | null; precio: number | null; vendor: string | null }[];
  asignaciones: Asignacion[];
  ediciones?: { fecha: string | null; motivo: string | null; total_antes: number | null; total_despues: number | null }[];
  notificaciones: Noti[];
  fulfillments: { tracking_number: string | null; tracking_company: string | null; estimated_delivery: string | null; creado: string | null }[];
  reembolsos: { total: number | null; currency: string | null; note: string | null; creado: string | null }[];
  timeline: { ts: string; evento: string }[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatCOP(v: number | null | undefined) {
  if (v == null) return "—";
  return new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(v);
}
function fecha(iso: string | null | undefined, conHora = true) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("es-CO", {
      day: "2-digit", month: "short", year: "2-digit",
      ...(conHora ? { hour: "2-digit", minute: "2-digit" } : {}),
    }).format(new Date(iso));
  } catch { return "—"; }
}

const TIPO_LABEL: Record<string, string> = {
  order_created: "Creado", order_paid: "Pagado", order_fulfilled: "Preparado",
  order_fulfilled_update: "Guía enviada", pickup_ready: "Listo p/ recoger",
  pickup_completed: "Retirado", review_shipping: "Reseña",
};
const tipoLabel = (t: string) => TIPO_LABEL[t] ?? t;

const ESTADO_META: Record<string, { label: string; color: string; bg: string }> = {
  accepted: { label: "Aceptado", color: "#9BC1D9", bg: "#122F43" },
  sent: { label: "Enviado", color: "#9BC1D9", bg: "#122F43" },
  delivered: { label: "Entregado", color: "#5CB85C", bg: "#0a1f0a" },
  read: { label: "Leído", color: "#39FF14", bg: "#0a1f0a" },
  failed: { label: "Falló", color: "#fca5a5", bg: "#2a0e0e" },
};
function EstadoBadge({ estado }: { estado: string | null }) {
  const m = (estado && ESTADO_META[estado]) || { label: estado ?? "—", color: C.sub, bg: C.panel2 };
  return (
    <span style={{
      fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 20,
      background: m.bg, color: m.color, border: `1px solid ${m.color}40`,
      fontFamily: "'Philosopher', serif", whiteSpace: "nowrap",
    }}>{m.label}</span>
  );
}
function EstadoFinanciero({ s }: { s: string | null }) {
  const map: Record<string, { t: string; c: string }> = {
    paid: { t: "Pagado", c: "#5CB85C" }, pending: { t: "Pendiente", c: "#B08343" },
    refunded: { t: "Reembolsado", c: "#fca5a5" }, partially_refunded: { t: "Reemb. parcial", c: "#fca5a5" },
    voided: { t: "Anulado", c: "#5C84A0" },
  };
  const m = (s && map[s]) || { t: s ?? "—", c: C.sub };
  return <span style={{ color: m.c, fontWeight: 700 }}>{m.t}</span>;
}

// ─── Estilos compartidos ────────────────────────────────────────────────────────
const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: C.sub, textTransform: "uppercase", letterSpacing: 1.5, fontFamily: "'Philosopher', serif" };
const th: React.CSSProperties = { ...label, textAlign: "left", padding: "8px 10px", borderBottom: `1px solid ${C.line}` };
const td: React.CSSProperties = { padding: "8px 10px", fontSize: 13.5, color: C.text, borderBottom: `1px solid ${C.lineSoft}`, fontFamily: "'Literata', serif" };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 16 }}>
      <h3 style={{ ...label, margin: "0 0 10px" }}>{title}</h3>
      {children}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// EDITOR: líneas vendidas del pedido (reemplaza las correcciones del Excel)
// ═══════════════════════════════════════════════════════════════════════════════
// Corrige precio, cantidad, proveedor o carta, y quita/añade líneas. Guarda en
// la BD local (base del Cierre de mes); NO toca inventario ni Shopify.

interface LineaEdit {
  key: string; id: number | null; proveedor: string; titulo: string; sku: string;
  acabado: string; cantidad: string; precio_unitario: string; no_fisico: boolean;
}

const inputSt: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "5px 7px",
  background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6,
  color: C.text, fontSize: 13, fontFamily: "'Literata', serif", outline: "none",
};

function numero(v: string): number {
  const n = Number(String(v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

function AsignacionesEditor({ n, asignaciones, ediciones, puedeEditar, onSaved }: {
  n: number;
  asignaciones: Asignacion[];
  ediciones: NonNullable<Detalle["ediciones"]>;
  puedeEditar: boolean;
  onSaved: (msg: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [lineas, setLineas] = useState<LineaEdit[]>([]);
  const [motivo, setMotivo] = useState("");
  const [proveedores, setProveedores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalActual = asignaciones.reduce((s, a) => s + (a.total ?? 0), 0);

  const empezar = async () => {
    setLineas(asignaciones.map((a) => ({
      key: `id-${a.id}`, id: a.id,
      proveedor: a.proveedor ?? "", titulo: a.titulo ?? "", sku: a.sku ?? "",
      acabado: a.acabado ?? "", cantidad: String(a.cantidad ?? 1),
      precio_unitario: String(a.precio_unitario ?? (a.total != null && a.cantidad ? a.total / a.cantidad : 0)),
      no_fisico: !!a.no_fisico,
    })));
    setMotivo(""); setError(null); setEditando(true);
    if (proveedores.length === 0) {
      try {
        const res = await fetch("/api/db?resource=proveedores");
        const data = await res.json();
        if (Array.isArray(data?.proveedores)) setProveedores(data.proveedores);
      } catch { /* el autocompletado es opcional */ }
    }
  };

  const cambiar = (key: string, campo: keyof LineaEdit, valor: string | boolean) =>
    setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, [campo]: valor } : l)));

  const quitar = (key: string) => setLineas((ls) => ls.filter((l) => l.key !== key));

  const anadir = () => setLineas((ls) => [...ls, {
    key: `nueva-${Date.now()}-${ls.length}`, id: null, proveedor: "The Vault", titulo: "",
    sku: "", acabado: "", cantidad: "1", precio_unitario: "", no_fisico: false,
  }]);

  const totalNuevo = lineas.reduce((s, l) => {
    const t = numero(l.cantidad) * numero(l.precio_unitario);
    return s + (Number.isFinite(t) ? t : 0);
  }, 0);

  const guardar = async () => {
    setError(null);
    for (const [i, l] of lineas.entries()) {
      if (!l.titulo.trim()) return setError(`Línea ${i + 1}: falta el nombre de la carta`);
      if (!(numero(l.cantidad) >= 1) || !Number.isInteger(numero(l.cantidad))) return setError(`"${l.titulo}": la cantidad debe ser un entero de 1 o más`);
      if (!(numero(l.precio_unitario) >= 0)) return setError(`"${l.titulo}": precio inválido`);
    }
    if (lineas.length === 0 && !window.confirm("Vas a dejar el pedido SIN cartas vendidas. ¿Seguro?")) return;
    setGuardando(true);
    try {
      const res = await fetch("/api/db", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resource: "pedido-asignaciones", n,
          payload: {
            motivo: motivo.trim() || null,
            lineas: lineas.map((l) => ({
              id: l.id, proveedor: l.proveedor, titulo: l.titulo, sku: l.sku || null,
              acabado: l.acabado || null, cantidad: numero(l.cantidad),
              precio_unitario: numero(l.precio_unitario), no_fisico: l.no_fisico,
            })),
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
      if (data?.status !== "success") {
        throw new Error(Array.isArray(data?.errors) ? data.errors.join(" · ") : (data?.message ?? "No se pudo guardar"));
      }
      setEditando(false);
      onSaved(`✓ Cambios guardados · total ${formatCOP(data.total_antes)} → ${formatCOP(data.total_despues)}`);
    } catch (e: any) {
      setError(e.message ?? "Error al guardar");
    } finally {
      setGuardando(false);
    }
  };

  const btn = (bg: string, color: string): React.CSSProperties => ({
    padding: "6px 14px", borderRadius: 8, border: `1px solid ${C.line}`,
    background: bg, color, fontWeight: 700, fontSize: 12.5, cursor: "pointer",
    fontFamily: "'Philosopher', serif",
  });

  return (
    <div style={{ gridColumn: editando ? "span 2" : undefined }}>
      <Card title={`Proveedores asignados (${asignaciones.length})`}>
        {!editando ? (
          <>
            {asignaciones.length === 0 ? <p style={{ color: C.sub, margin: 0 }}>Aún no alistado.</p> : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Proveedor</th><th style={th}>Carta</th><th style={th}>Cant</th><th style={th}>Total</th></tr></thead>
                <tbody>
                  {asignaciones.map((a) => (
                    <tr key={a.id}>
                      <td style={td}><b style={{ color: C.goldDim }}>{a.proveedor ?? "—"}</b></td>
                      <td style={td}>{a.titulo ?? "—"}{a.acabado === "Foil" ? " ✨" : ""}{a.no_fisico ? " 👻" : ""}</td>
                      <td style={td}>{a.cantidad ?? "—"}</td>
                      <td style={{ ...td, color: C.gold }}>{formatCOP(a.total)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td style={td} colSpan={3}><b style={{ color: C.sub }}>Total cartas</b></td>
                    <td style={{ ...td, color: C.gold, fontWeight: 700 }}>{formatCOP(totalActual)}</td>
                  </tr>
                </tbody>
              </table>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
              {puedeEditar && (
                <button onClick={empezar} style={btn(C.panel2, C.gold)}>✏️ Editar líneas</button>
              )}
              {ediciones.length > 0 && (
                <span style={{ fontSize: 12, color: C.sub }}>
                  Editado {ediciones.length} vez{ediciones.length !== 1 ? "es" : ""} · última {fecha(ediciones[0].fecha)}
                  {ediciones[0].motivo ? ` (${ediciones[0].motivo})` : ""}
                </span>
              )}
            </div>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p style={{ margin: 0, fontSize: 12, color: C.sub }}>
              Corrige lo vendido en este pedido. Los cambios se reflejan en el Cierre de mes;
              no modifican el inventario ni el pedido en Shopify.
            </p>
            <datalist id={`prov-${n}`}>{proveedores.map((p) => <option key={p} value={p} />)}</datalist>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>Proveedor</th><th style={th}>Carta</th><th style={{ ...th, width: 95 }}>Acabado</th>
                <th style={{ ...th, width: 64 }}>Cant</th><th style={{ ...th, width: 110 }}>Precio unit.</th>
                <th style={{ ...th, width: 100 }}>Total</th><th style={{ ...th, width: 34 }} />
              </tr></thead>
              <tbody>
                {lineas.map((l) => {
                  const t = numero(l.cantidad) * numero(l.precio_unitario);
                  return (
                    <tr key={l.key}>
                      <td style={td}><input style={inputSt} list={`prov-${n}`} value={l.proveedor} onChange={(e) => cambiar(l.key, "proveedor", e.target.value)} /></td>
                      <td style={td}><input style={inputSt} value={l.titulo} placeholder="Nombre de la carta" onChange={(e) => cambiar(l.key, "titulo", e.target.value)} /></td>
                      <td style={td}>
                        <select style={inputSt} value={l.acabado} onChange={(e) => cambiar(l.key, "acabado", e.target.value)}>
                          <option value="">—</option><option value="No Foil">No Foil</option><option value="Foil">Foil</option>
                          {l.acabado && !["No Foil", "Foil"].includes(l.acabado) && <option value={l.acabado}>{l.acabado}</option>}
                        </select>
                      </td>
                      <td style={td}><input style={inputSt} inputMode="numeric" value={l.cantidad} onChange={(e) => cambiar(l.key, "cantidad", e.target.value)} /></td>
                      <td style={td}><input style={inputSt} inputMode="numeric" value={l.precio_unitario} onChange={(e) => cambiar(l.key, "precio_unitario", e.target.value)} /></td>
                      <td style={{ ...td, color: C.gold }}>{Number.isFinite(t) ? formatCOP(t) : "—"}</td>
                      <td style={td}>
                        <button onClick={() => quitar(l.key)} title="Quitar esta línea" style={{ ...btn("#2a0e0e", "#fca5a5"), padding: "4px 9px" }}>✕</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <button onClick={anadir} style={btn(C.panel2, C.text)}>＋ Añadir carta</button>
              <span style={{ fontSize: 13, color: C.sub }}>
                Total: {formatCOP(totalActual)} → <b style={{ color: C.gold }}>{formatCOP(totalNuevo)}</b>
              </span>
            </div>
            <input style={inputSt} value={motivo} placeholder="Motivo del cambio (opcional): p. ej. cliente cambió una carta" onChange={(e) => setMotivo(e.target.value)} />
            {error && <p style={{ color: "#fca5a5", margin: 0, fontSize: 13 }}>⚠️ {error}</p>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setEditando(false)} disabled={guardando} style={btn(C.panel2, C.sub)}>Cancelar</button>
              <button onClick={guardar} disabled={guardando} style={btn(C.goldDim, "#0E151D")}>
                {guardando ? "Guardando…" : "✓ Guardar cambios"}
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// VISTA: DETALLE "todo sobre un pedido"
// ═══════════════════════════════════════════════════════════════════════════════
function DetallePedido({ n, onClose }: { n: number; onClose: () => void }) {
  const [d, setD] = useState<Detalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rev, setRev] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true); setError(null);
      try {
        const res = await fetch(`/api/db?resource=pedido&n=${n}`);
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
        if (!data || data.status === "not_found") throw new Error(`El pedido #${n} no está en la BD`);
        if (vivo) setD(data);
      } catch (e: any) { if (vivo) setError(e.message); }
      finally { if (vivo) setLoading(false); }
    })();
    return () => { vivo = false; };
  }, [n, rev]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={onClose} style={{
          width: 34, height: 34, borderRadius: 8, background: C.panel2,
          border: `1px solid ${C.line}`, color: C.gold, fontSize: 18, cursor: "pointer",
        }}>←</button>
        <h2 style={{ fontFamily: "'Philosopher', serif", color: C.text, margin: 0, fontSize: 22 }}>
          Pedido #{n}
        </h2>
      </div>

      {loading && <p style={{ color: C.sub }}>Cargando…</p>}
      {aviso && (
        <div style={{
          padding: "10px 16px", borderRadius: 8, background: "#1a1206",
          border: `1px solid ${C.goldDim}`, color: C.gold, fontSize: 13, fontWeight: 600,
        }}>{aviso}</div>
      )}
      {error && <p style={{ color: "#fca5a5" }}>{error}</p>}

      {d && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, alignItems: "start" }}>
          {/* Cliente + pedido */}
          <Card title="Cliente">
            <div style={{ fontSize: 16, color: C.text, fontWeight: 700 }}>{d.cliente.nombre ?? "—"}</div>
            <div style={{ fontSize: 13, color: C.sub, fontFamily: "monospace", marginTop: 4 }}>
              {[d.cliente.telefono, d.cliente.email].filter(Boolean).join("  ·  ") || "—"}
            </div>
            {d.cliente.direccion && (d.cliente.direccion.direccion1 || d.cliente.direccion.ciudad) && (
              <div style={{ fontSize: 13, color: C.sub, marginTop: 6 }}>
                {[d.cliente.direccion.direccion1, d.cliente.direccion.ciudad, d.cliente.direccion.provincia].filter(Boolean).join(", ")}
              </div>
            )}
          </Card>

          <Card title="Pedido">
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 10px", fontSize: 13.5 }}>
              <span style={{ color: C.sub }}>Estado</span><span><EstadoFinanciero s={d.order.financial_status} />{d.order.shopify_cancelado ? " · ❌ cancelado" : ""}</span>
              <span style={{ color: C.sub }}>Total</span><span style={{ color: C.gold, fontWeight: 700 }}>{formatCOP(d.order.total)}</span>
              <span style={{ color: C.sub }}>Envío</span><span style={{ color: C.text }}>{d.order.is_pickup ? "🏬 Retiro en tienda" : (d.order.shipping_method ?? "—")}</span>
              <span style={{ color: C.sub }}>Alistado</span><span style={{ color: C.text }}>{d.order.alistado ? fecha(d.order.alistado) : "—"}</span>
              <span style={{ color: C.sub }}>Creado</span><span style={{ color: C.text }}>{fecha(d.order.shopify_creado)}</span>
              {Array.isArray(d.order.tracking_numbers) && d.order.tracking_numbers.length > 0 && (
                <><span style={{ color: C.sub }}>Guía</span><span style={{ color: C.text }}>📦 {d.order.tracking_numbers.join(", ")}</span></>
              )}
            </div>
          </Card>

          {/* Notificaciones con estado */}
          <div style={{ gridColumn: "span 2" }}>
            <Card title={`Notificaciones (${d.notificaciones.length})`}>
              {d.notificaciones.length === 0 ? <p style={{ color: C.sub, margin: 0 }}>Sin notificaciones.</p> : (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={th}>Tipo</th><th style={th}>Teléfono</th><th style={th}>Enviada</th><th style={th}>Estado</th><th style={th}>Entregada</th><th style={th}>Leída</th></tr></thead>
                  <tbody>
                    {d.notificaciones.map((nt, i) => (
                      <tr key={i}>
                        <td style={td}><b style={{ color: C.text }}>{tipoLabel(nt.tipo)}</b></td>
                        <td style={{ ...td, fontFamily: "monospace", color: C.sub }}>{nt.telefono ?? "—"}</td>
                        <td style={td}>{fecha(nt.enviada)}</td>
                        <td style={td}><EstadoBadge estado={nt.estado} /></td>
                        <td style={td}>{fecha(nt.entregada)}</td>
                        <td style={td}>{fecha(nt.leida)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          {/* Items */}
          <Card title={`Items (${d.items.length})`}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Carta</th><th style={th}>SKU</th><th style={th}>Cant</th><th style={th}>Precio</th></tr></thead>
              <tbody>
                {d.items.map((it, i) => (
                  <tr key={i}>
                    <td style={td}>{it.titulo ?? "—"}</td>
                    <td style={{ ...td, fontFamily: "monospace", color: C.sub, fontSize: 12 }}>{it.sku ?? "—"}</td>
                    <td style={td}>{it.cantidad ?? "—"}</td>
                    <td style={{ ...td, color: C.gold }}>{formatCOP(it.precio)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Asignaciones por proveedor (editables: reemplaza el Excel) */}
          <AsignacionesEditor
            n={n}
            asignaciones={d.asignaciones}
            ediciones={d.ediciones ?? []}
            // Solo pedidos ya alistados: antes de alistar, el alistador
            // registra las líneas y se duplicarían.
            puedeEditar={!!d.order.alistado || d.asignaciones.length > 0}
            onSaved={(msg) => { setAviso(msg); setRev((r) => r + 1); }}
          />

          {/* Timeline */}
          <div style={{ gridColumn: "span 2" }}>
            <Card title="Línea de tiempo">
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {d.timeline.map((t, i) => (
                  <div key={i} style={{ display: "flex", gap: 12, fontSize: 13 }}>
                    <span style={{ color: C.sub, fontFamily: "monospace", minWidth: 130 }}>{fecha(t.ts)}</span>
                    <span style={{ color: C.text }}>
                      {t.evento.startsWith("notif:") ? `✉️ ${tipoLabel(t.evento.slice(6))}`
                        : t.evento === "pedido_creado" ? "🟡 Pedido creado"
                        : t.evento === "alistado" ? "📋 Alistado"
                        : t.evento === "fulfillment" ? "📦 Fulfillment"
                        : t.evento === "reembolso" ? "💸 Reembolso"
                        : t.evento === "cancelado" ? "❌ Cancelado" : t.evento}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Reembolsos (si hay) */}
          {d.reembolsos.length > 0 && (
            <div style={{ gridColumn: "span 2" }}>
              <Card title={`Reembolsos (${d.reembolsos.length})`}>
                {d.reembolsos.map((r, i) => (
                  <div key={i} style={{ fontSize: 13.5, color: C.text }}>
                    💸 {formatCOP(r.total)} {r.currency ?? ""} · {fecha(r.creado)} {r.note ? `· ${r.note}` : ""}
                  </div>
                ))}
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// VISTA: LISTA DE PEDIDOS
// ═══════════════════════════════════════════════════════════════════════════════
function ListaPedidos({ onAbrir }: { onAbrir: (n: number) => void }) {
  const [q, setQ] = useState("");
  const [filas, setFilas] = useState<PedidoFila[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async (busq: string) => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/db?resource=pedidos&limit=80${busq ? `&q=${encodeURIComponent(busq)}` : ""}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
      setFilas(data.pedidos ?? []); setTotal(data.total ?? 0);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(""); }, [cargar]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <form onSubmit={(e) => { e.preventDefault(); cargar(q.trim()); }} style={{ display: "flex", gap: 8 }}>
        <input
          value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nº de pedido o cliente…"
          style={{
            flex: 1, padding: "10px 14px", borderRadius: 8, fontSize: 14,
            background: C.panel2, border: `1px solid ${C.line}`, color: C.text,
            fontFamily: "'Literata', serif",
          }}
        />
        <button type="submit" style={{
          padding: "10px 22px", borderRadius: 8, background: C.goldDim, color: C.text,
          border: `1px solid ${C.goldDim}`, fontWeight: 700, cursor: "pointer",
          fontFamily: "'Philosopher', serif",
        }}>Buscar</button>
      </form>

      {error && <p style={{ color: "#fca5a5" }}>{error}</p>}
      {loading ? <p style={{ color: C.sub }}>Cargando…</p> : (
        <>
          <span style={{ ...label }}>{total} pedidos</span>
          <div style={{ overflowX: "auto", background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }}>
              <thead><tr>
                <th style={th}>Pedido</th><th style={th}>Cliente</th><th style={th}>Estado</th>
                <th style={th}>Total</th><th style={th}>Envío</th><th style={th}>Notifs</th><th style={th}>Creado</th>
              </tr></thead>
              <tbody>
                {filas.map((p) => (
                  <tr key={p.order_number}
                    onClick={() => onAbrir(p.order_number)}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = C.panel2)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={{ ...td, fontWeight: 700, color: C.gold }}>{p.order_name}</td>
                    <td style={td}>{p.cliente ?? "—"}</td>
                    <td style={td}><EstadoFinanciero s={p.financial_status} />{p.cancelado ? " ❌" : ""}{p.alistado ? " 📋" : ""}</td>
                    <td style={{ ...td, color: C.gold }}>{formatCOP(p.total)}</td>
                    <td style={td}>{p.is_pickup ? "🏬" : "🚚"}</td>
                    <td style={td}>{p.n_notificaciones}</td>
                    <td style={{ ...td, color: C.sub }}>{fecha(p.creado, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// VISTA: FEED DE NOTIFICACIONES
// ═══════════════════════════════════════════════════════════════════════════════
const TIPOS = ["", "order_created", "order_paid", "order_fulfilled", "order_fulfilled_update", "pickup_ready", "pickup_completed", "review_shipping"];

function FeedNotificaciones({ onAbrir }: { onAbrir: (n: number) => void }) {
  const [tipo, setTipo] = useState("");
  const [pedido, setPedido] = useState("");
  const [filas, setFilas] = useState<Noti[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async (t: string, ped: string) => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ resource: "notificaciones", limit: "100" });
      if (t) params.set("tipo", t);
      if (ped.trim()) params.set("pedido", ped.trim());
      const res = await fetch(`/api/db?${params.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
      setFilas(data.notificaciones ?? []); setTotal(data.total ?? 0);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar("", ""); }, [cargar]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select value={tipo} onChange={(e) => { setTipo(e.target.value); cargar(e.target.value, pedido); }}
          style={{ padding: "10px 14px", borderRadius: 8, background: C.panel2, border: `1px solid ${C.line}`, color: C.text, fontFamily: "'Literata', serif", fontSize: 14 }}>
          {TIPOS.map((t) => <option key={t} value={t}>{t === "" ? "Todos los tipos" : tipoLabel(t)}</option>)}
        </select>
        <form onSubmit={(e) => { e.preventDefault(); cargar(tipo, pedido); }} style={{ display: "flex", gap: 8, flex: 1 }}>
          <input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Filtrar por nº de pedido…"
            style={{ flex: 1, minWidth: 160, padding: "10px 14px", borderRadius: 8, background: C.panel2, border: `1px solid ${C.line}`, color: C.text, fontFamily: "'Literata', serif", fontSize: 14 }} />
          <button type="submit" style={{ padding: "10px 20px", borderRadius: 8, background: C.goldDim, color: C.text, border: `1px solid ${C.goldDim}`, fontWeight: 700, cursor: "pointer", fontFamily: "'Philosopher', serif" }}>Filtrar</button>
        </form>
      </div>

      {error && <p style={{ color: "#fca5a5" }}>{error}</p>}
      {loading ? <p style={{ color: C.sub }}>Cargando…</p> : (
        <>
          <span style={label}>{total} notificaciones</span>
          <div style={{ overflowX: "auto", background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead><tr>
                <th style={th}>Pedido</th><th style={th}>Tipo</th><th style={th}>Teléfono</th>
                <th style={th}>Enviada</th><th style={th}>Estado</th><th style={th}>Entregada</th><th style={th}>Leída</th>
              </tr></thead>
              <tbody>
                {filas.map((n, i) => (
                  <tr key={i}
                    onClick={() => { const num = parseInt((n.order_name ?? "").replace("#", ""), 10); if (!isNaN(num)) onAbrir(num); }}
                    style={{ cursor: n.order_name ? "pointer" : "default" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = C.panel2)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={{ ...td, fontWeight: 700, color: C.gold }}>{n.order_name ?? "—"}</td>
                    <td style={td}>{tipoLabel(n.tipo)}</td>
                    <td style={{ ...td, fontFamily: "monospace", color: C.sub }}>{n.telefono ?? "—"}</td>
                    <td style={td}>{fecha(n.enviada)}</td>
                    <td style={td}><EstadoBadge estado={n.estado} /></td>
                    <td style={td}>{fecha(n.entregada)}</td>
                    <td style={td}>{fecha(n.leida)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PÁGINA
// ═══════════════════════════════════════════════════════════════════════════════
export default function ConsultasPage() {
  const [tab, setTab] = useState<"pedidos" | "notificaciones">("pedidos");
  const [detalle, setDetalle] = useState<number | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/db?resource=resumen");
        if (res.ok) setResumen(await res.json());
      } catch { /* informativo */ }
    })();
  }, []);

  const tabBtn = (id: "pedidos" | "notificaciones", txt: string) => (
    <button onClick={() => { setTab(id); setDetalle(null); }} style={{
      padding: "9px 20px", borderRadius: 8, cursor: "pointer",
      fontFamily: "'Philosopher', serif", fontWeight: 700, fontSize: 14,
      background: tab === id ? C.goldDim : C.panel2,
      color: tab === id ? C.text : C.sub,
      border: `1px solid ${tab === id ? C.goldDim : C.line}`,
    }}>{txt}</button>
  );

  const stat = (n: number | undefined, t: string) => (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <span style={{ fontFamily: "'Philosopher', serif", fontSize: 22, fontWeight: 700, color: C.gold }}>{n ?? "—"}</span>
      <span style={label}>{t}</span>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'Literata', Georgia, serif", padding: 20 }}>
      <div style={{ maxWidth: 1200, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        <h1 style={{ fontFamily: "'Philosopher', serif", color: C.text, margin: 0, fontSize: 26 }}>
          Consultas de la base de datos
        </h1>

        {/* Resumen */}
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap", padding: "14px 18px", background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12 }}>
          {stat(resumen?.pedidos, "Pedidos")}
          {stat(resumen?.clientes, "Clientes")}
          {stat(resumen?.notificaciones, "Notificaciones")}
          {stat(resumen?.fulfillments, "Fulfillments")}
          {stat(resumen?.reembolsos, "Reembolsos")}
        </div>

        {detalle != null ? (
          <DetallePedido n={detalle} onClose={() => setDetalle(null)} />
        ) : (
          <>
            <div style={{ display: "flex", gap: 8 }}>
              {tabBtn("pedidos", "Pedidos")}
              {tabBtn("notificaciones", "Notificaciones")}
            </div>
            {tab === "pedidos"
              ? <ListaPedidos onAbrir={setDetalle} />
              : <FeedNotificaciones onAbrir={setDetalle} />}
          </>
        )}
      </div>
    </div>
  );
}
