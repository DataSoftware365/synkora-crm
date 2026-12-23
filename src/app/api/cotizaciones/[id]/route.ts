import { apiError, parseBody, withAuth } from "@/lib/api";
import { cotizacionSchema, type CotizacionInput } from "@/lib/cotizaciones";
import { soloConCotizaciones } from "@/server/cotizaciones/flag";
import { borrar, editar } from "@/server/cotizaciones/servicio";
import type { z } from "zod";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PUT = soloConCotizaciones(
  withAuth(async (session, req: Request, ctx: Ctx) => {
    const body = await parseBody(req, cotizacionSchema as unknown as z.ZodType<CotizacionInput>);
    if (!body.ok) return body.response;
    const r = await editar(session.organizationId, (await ctx.params).id, body.data);
    return r.ok ? Response.json({ cotizacion: r.valor }) : apiError(r.status, r.code, r.mensaje);
  })
);

export const DELETE = soloConCotizaciones(
  withAuth(async (session, _req: Request, ctx: Ctx) => {
    const r = await borrar(session.organizationId, (await ctx.params).id);
    return r.ok ? Response.json({ ok: true }) : apiError(r.status, r.code, r.mensaje);
  })
);
