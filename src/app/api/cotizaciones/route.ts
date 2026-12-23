import { apiError, parseBody, withAuth } from "@/lib/api";
import { EN_CAMINO, cotizacionSchema, type CotizacionInput } from "@/lib/cotizaciones";
import { soloConCotizaciones } from "@/server/cotizaciones/flag";
import { crear, listar, sincronizarPronto } from "@/server/cotizaciones/servicio";
import type { z } from "zod";

export const dynamic = "force-dynamic";

export const GET = soloConCotizaciones(
  withAuth(async (session, req: Request) => {
    const contactId = new URL(req.url).searchParams.get("contacto") ?? undefined;
    const cotizaciones = await listar(session.organizationId, contactId);
    // Quien está mirando no espera al barrido: la próxima lectura ya lo trae.
    if (cotizaciones.some((c) => EN_CAMINO.includes(c.estado))) sincronizarPronto();
    return Response.json({ cotizaciones });
  })
);

export const POST = soloConCotizaciones(
  withAuth(async (session, req: Request) => {
    const body = await parseBody(req, cotizacionSchema as unknown as z.ZodType<CotizacionInput>);
    if (!body.ok) return body.response;
    const r = await crear(session.organizationId, session.userId, body.data);
    return r.ok
      ? Response.json({ cotizacion: r.valor }, { status: 201 })
      : apiError(r.status, r.code, r.mensaje);
  })
);
