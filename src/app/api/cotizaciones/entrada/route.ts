import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolveInstanceOrg } from "@/server/bot/auth";
import { cotizadorConfig, soloConCotizaciones } from "@/server/cotizaciones/flag";
import { recibirDeLaWeb } from "@/server/cotizaciones/servicio";

export const dynamic = "force-dynamic";

const schema = z.object({
  fila: z.record(z.string(), z.unknown()),
  lineas: z.array(z.record(z.string(), z.unknown())).max(50).default([]),
});

function claveCorrecta(req: Request): boolean {
  const a = Buffer.from(req.headers.get("x-cotizador-clave") ?? "");
  const b = Buffer.from(cotizadorConfig()?.clave ?? "");
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

/** Lo llama el flujo «Contactos» de n8n con cada solicitud de la web. */
export const POST = soloConCotizaciones(async (req: Request) => {
  if (!claveCorrecta(req)) {
    const rl = checkRateLimit(`cotizador-fail:${clientIp(req.headers)}`, { windowMs: 60_000, max: 30 });
    return rl.allowed
      ? apiError(401, "unauthorized", "No autorizado")
      : apiError(429, "rate_limited", "Demasiados intentos fallidos");
  }
  const body = await parseBody(req, schema as unknown as z.ZodType<z.output<typeof schema>>);
  if (!body.ok) return body.response;
  const org = await resolveInstanceOrg();
  if (!org) return apiError(503, "sin_organizacion", "El CRM todavía no tiene negocio");
  try {
    const r = await recibirDeLaWeb(org, body.data.fila, body.data.lineas);
    return Response.json({ ok: true, ...r }, { status: r.nueva ? 201 : 200 });
  } catch (err) {
    console.error("[cotizaciones] entrada:", (err as Error).message);
    return apiError(500, "internal", "Error interno");
  }
});
