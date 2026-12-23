import { notFound } from "next/navigation";
import { CotizacionesClient } from "@/components/cotizaciones/cotizaciones-client";
import { cotizacionesEnabled } from "@/server/cotizaciones/flag";

export const dynamic = "force-dynamic";

export default function CotizacionesPage() {
  if (!cotizacionesEnabled()) notFound();
  return <CotizacionesClient />;
}
