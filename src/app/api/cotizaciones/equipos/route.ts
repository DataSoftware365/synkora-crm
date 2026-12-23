import { withAuth } from "@/lib/api";
import { soloConCotizaciones } from "@/server/cotizaciones/flag";
import { listaDeEquipos } from "@/server/cotizaciones/servicio";

export const dynamic = "force-dynamic";

export const GET = soloConCotizaciones(
  withAuth(async () => Response.json({ equipos: await listaDeEquipos() }))
);
