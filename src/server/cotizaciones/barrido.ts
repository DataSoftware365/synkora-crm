import { cotizacionesEnabled } from "@/server/cotizaciones/flag";
import { sincronizar } from "@/server/cotizaciones/servicio";

const CADA_MS = 20_000;
const g = globalThis as unknown as { __cotizacionesTimer?: ReturnType<typeof setInterval> };

/** Sigue las cotizaciones en camino aunque nadie tenga la pantalla abierta. */
export function arrancarBarrido(): void {
  if (!cotizacionesEnabled() || g.__cotizacionesTimer) return;
  g.__cotizacionesTimer = setInterval(() => {
    sincronizar().catch((err) => console.error("[cotizaciones] barrido:", (err as Error).message));
  }, CADA_MS);
  g.__cotizacionesTimer.unref?.();
}
