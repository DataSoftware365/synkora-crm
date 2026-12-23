import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { soloConCotizaciones } from "@/server/cotizaciones/flag";
import { pedir } from "@/server/cotizaciones/servicio";

export const dynamic = "force-dynamic";
const schema = z.object({ modo: z.enum(["previa", "enviar"]) });

export const POST = soloConCotizaciones(
  withAuth(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
    const body = await parseBody(req, schema);
    if (!body.ok) return body.response;
    const r = await pedir(session.organizationId, (await ctx.params).id, body.data.modo);
    return r.ok ? Response.json({ cotizacion: r.valor }) : apiError(r.status, r.code, r.mensaje);
  })
);
