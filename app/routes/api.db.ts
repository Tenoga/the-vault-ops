import { json } from "@remix-run/node";
import type { LoaderFunctionArgs } from "@remix-run/node";

// Proxy de SOLO LECTURA hacia los endpoints /db del backend (FastAPI).
// El front llama /api/db?resource=... y aquí se reenvía con el API key.
//
//   resource=resumen
//   resource=pedidos&q=&limit=&offset=
//   resource=pedido&n=1842
//   resource=notificaciones&tipo=&pedido=&limit=&offset=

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
