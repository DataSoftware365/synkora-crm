import { SERVICIO_HOJA, type CotizacionInput, type FilaHoja } from "@/lib/cotizaciones";
import { cotizadorConfig } from "@/server/cotizaciones/flag";

/**
 * La única puerta hacia el flujo «Cotizaciones del CRM» de n8n. La dirección
 * sale del despliegue, nunca de una petición, y la clave viaja en cabecera.
 *
 * Tres resultados, y la diferencia importa: `rechazo` es una respuesta clara
 * (se enseña), `sin_respuesta` es no saber si llegó (se repite más tarde: el
 * flujo reconoce la cotización por su id y no la duplica).
 */
export type Respuesta<T> =
  | { tipo: "ok"; datos: T }
  | { tipo: "rechazo"; mensaje: string }
  | { tipo: "sin_respuesta"; mensaje: string };

const ESPERA_MS = 25_000;

async function llamar<T>(cuerpo: Record<string, unknown>): Promise<Respuesta<T>> {
  const cfg = cotizadorConfig();
  if (!cfg) return { tipo: "rechazo", mensaje: "El cotizador no está configurado" };
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-cotizador-clave": cfg.clave },
      body: JSON.stringify(cuerpo),
      redirect: "error",
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (res.status === 401 || res.status === 403) {
      return { tipo: "rechazo", mensaje: "n8n no aceptó la clave del cotizador" };
    }
    if (res.status === 404) {
      return { tipo: "rechazo", mensaje: "El flujo de cotizaciones no está activo en n8n" };
    }
    const json = (await res.json().catch(() => null)) as
      | ({ ok?: boolean; error?: string } & T)
      | null;
    if (!res.ok || !json) return { tipo: "sin_respuesta", mensaje: `n8n respondió ${res.status}` };
    if (json.ok !== true) {
      return { tipo: "rechazo", mensaje: String(json.error ?? "n8n rechazó la cotización").slice(0, 400) };
    }
    return { tipo: "ok", datos: json };
  } catch (err) {
    return { tipo: "sin_respuesta", mensaje: (err as Error).name };
  }
}

export function guardarEnHoja(q: {
  id: string;
  sheetDate: string;
  modo: "previa" | "enviar";
  data: CotizacionInput;
}): Promise<Respuesta<{ repetir?: boolean }>> {
  const { contactId: _contacto, tipo, ...resto } = q.data;
  return llamar({
    accion: "guardar",
    id: q.id,
    fecha: q.sheetDate,
    modo: q.modo,
    servicio: SERVICIO_HOJA[tipo],
    datos: resto,
  });
}

export function estadoEnHoja(
  ids: string[]
): Promise<Respuesta<{ cotizaciones: Record<string, FilaHoja> }>> {
  return llamar({ accion: "estado", ids });
}

export function equiposDeLaHoja(): Promise<Respuesta<{ equipos: string[] }>> {
  return llamar({ accion: "equipos" });
}
