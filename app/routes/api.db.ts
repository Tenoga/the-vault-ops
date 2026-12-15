import { json } from "@remix-run/node";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";

// Proxy hacia los endpoints /db del backend (FastAPI). El front llama
// /api/db?resource=... y aquí se reenvía con el API key. Las lecturas van
// por el loader (GET); la ÚNICA escritura permitida es guardar la config
// del cierre (action POST -> PUT /db/cierre/config).
//
//   resource=resumen
//   resource=pedidos&q=&limit=&offset=
//   resource=pedido&n=1842
//   resource=notificaciones&tipo=&pedido=&limit=&offset=
//   resource=cierre&mes=2026-10
//   resource=cierre-config
//   resource=proveedores
//   (POST) { resource: "cierre-config", payload: {...} }
//   (POST) { resource: "pedido-asignaciones", n: 1842, payload: { lineas, motivo } }

const API_BASE = process.env.THEVAULT_API_URL!;
const API_KEY = process.env.THEVAULT_API_KEY!;

function backendPath(url: URL): string | null {
  const resource = url.searchParams.get("resource");

  const qs = (keys: string[]) => {
    const p = new URLSearchParams();
    for (const k of keys) {
      const v = url.searchParams.get(k);
      if (v != null && v !== "") p.set(k, v);
    }
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  switch (resource) {
    case "resumen":
      return "/db/resumen";
    case "pedidos":
      return `/db/pedidos${qs(["q", "limit", "offset"])}`;
    case "pedido": {
      const n = (url.searchParams.get("n") ?? "").replace("#", "").trim();
      return n ? `/db/pedidos/${encodeURIComponent(n)}` : null;
    }
    case "notificaciones":
      return `/db/notificaciones${qs(["tipo", "pedido", "limit", "offset"])}`;
    case "cierre":
      return `/db/cierre${qs(["mes"])}`;
    case "cierre-config":
      return "/db/cierre/config";
    case "cierre-movimientos":
      return `/db/cierre/movimientos${qs(["mes"])}`;
    case "proveedores":
      return "/db/proveedores";
    default:
      return null;
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const path = backendPath(url);

  if (!path) {
    return json({ error: "Recurso inválido" }, { status: 400 });
  }

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: {
        "x-api-key": API_KEY,
        "ngrok-skip-browser-warning": "true",
      },
    });

    if (!response.ok) {
      return json(
        { error: `Error consultando la BD (HTTP ${response.status})` },
        { status: response.status },
      );
    }

    return json(await response.json());
  } catch (e) {
    return json(
      { error: `No se pudo contactar el backend: ${(e as Error).message}` },
      { status: 502 },
    );
  }
}

// Escrituras permitidas:
//   { resource: "cierre-config", payload }            -> PUT /db/cierre/config
//   { resource: "cierre-movimientos", mes, payload }  -> PUT /db/cierre/movimientos?mes=
//   { resource: "pedido-asignaciones", n, payload }   -> PUT /db/pedidos/{n}/asignaciones
//     (corrige las líneas vendidas de un pedido en la BD local; no toca Shopify)
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Método no permitido" }, { status: 405 });
  }
  try {
    const body = await request.json().catch(() => null);
    let backendUrl: string | null = null;
    if (body?.resource === "cierre-config") {
      backendUrl = `${API_BASE}/db/cierre/config`;
    } else if (body?.resource === "cierre-movimientos" && body?.mes) {
      backendUrl = `${API_BASE}/db/cierre/movimientos?mes=${encodeURIComponent(body.mes)}`;
    } else if (body?.resource === "pedido-asignaciones" && body?.n) {
      const n = String(body.n).replace("#", "").trim();
      backendUrl = `${API_BASE}/db/pedidos/${encodeURIComponent(n)}/asignaciones`;
    }
    if (!backendUrl) {
      return json({ error: "Recurso no permitido" }, { status: 400 });
    }
    const response = await fetch(backendUrl, {
      method: "PUT",
      headers: {
        "x-api-key": API_KEY,
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true",
      },
      body: JSON.stringify(body.payload ?? {}),
    });
    if (!response.ok) {
      return json(
        { error: `Error guardando (HTTP ${response.status})` },
        { status: response.status },
      );
    }
    return json(await response.json());
  } catch (e) {
    return json(
      { error: `No se pudo contactar el backend: ${(e as Error).message}` },
      { status: 502 },
    );
  }
}
