/**
 * Cotizaciones — existe solo si el despliegue trae la dirección del flujo de
 * n8n y su clave. Mismo patrón que `AGENDA` (ADR-001): apagada, sus rutas dan
 * 404 y el menú no la menciona. Se lee de `process.env` directo a propósito.
 */
export function cotizadorConfig(): { url: string; clave: string } | null {
  const url = (process.env.COTIZADOR_URL ?? "").trim();
  const clave = (process.env.COTIZADOR_CLAVE ?? "").trim();
  if (!/^https?:\/\//.test(url) || clave.length < 24) return null;
  return { url, clave };
}

export function cotizacionesEnabled(): boolean {
  return cotizadorConfig() !== null;
}

/** Envuelve una ruta: apagado el módulo no existe, ni para pedir sesión. */
export function soloConCotizaciones<Args extends unknown[]>(
  ruta: (...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) =>
    cotizacionesEnabled() ? ruta(...args) : new Response(null, { status: 404 });
}
