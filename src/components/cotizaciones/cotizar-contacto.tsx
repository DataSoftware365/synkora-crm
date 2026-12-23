"use client";

import { useCallback, useState } from "react";
import { FileText } from "lucide-react";
import { pesos, type CotizacionDto, type CotizacionInput } from "@/lib/cotizaciones";
import type { FichaDto } from "@/lib/types";
import { useCargar } from "@/components/use-cargar";
import { Button } from "@/components/ui/button";
import { CotizacionDialog } from "./cotizacion-dialog";
import { EstadoBadge } from "./cotizaciones-client";

/** Lo que el agente ya anotó en la ficha, para no volver a escribirlo. */
export function desdeFicha(ficha: FichaDto): Partial<CotizacionInput> {
  const dato = (re: RegExp, max: number) => {
    const e = Object.entries(ficha).find(
      ([k, v]) => re.test(k.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) && typeof v === "string"
    );
    return e ? String(e[1]).trim().slice(0, max) : "";
  };
  return {
    empresa: dato(/^(empresa|negocio|razon_?social)/i, 200),
    correo: dato(/^(correo|e-?mail)/i, 120),
    municipio: dato(/^(municipio|ciudad|ubicacion)/i, 80),
  };
}

/** En el panel del chat: el botón Cotizar y las cotizaciones de esa persona. */
export function CotizarContacto({
  contactId,
  nombre,
  telefono,
  ficha,
}: {
  contactId: string;
  nombre: string;
  telefono: string | null;
  ficha: FichaDto;
}) {
  // null = el módulo no existe en esta instancia (404) o aún carga.
  const [lista, setLista] = useState<CotizacionDto[] | null>(null);
  const [abierta, setAbierta] = useState<CotizacionDto | "nueva" | null>(null);
  const cargar = useCallback(async () => {
    const r = await fetch(`/api/cotizaciones?contacto=${encodeURIComponent(contactId)}`).catch(() => null);
    if (r?.ok) setLista(((await r.json()) as { cotizaciones: CotizacionDto[] }).cotizaciones);
  }, [contactId]);
  useCargar(cargar);

  if (lista === null) return null;
  return (
    <section className="border-b p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="kicker">Cotizaciones</p>
        <Button size="sm" variant="secondary" onClick={() => setAbierta("nueva")}>
          <FileText className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.8} /> Cotizar
        </Button>
      </div>
      {lista.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {lista.slice(0, 5).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setAbierta(c)}
                className="flex w-full flex-wrap items-center justify-between gap-1.5 rounded-md border bg-card px-2.5 py-2 text-left text-xs hover:bg-accent"
              >
                <span className="font-medium">
                  {c.numero ?? (c.lineas[0]?.equipo || "Sin equipo")}
                  {c.totalCents !== null && (
                    <span className="ml-1.5 font-normal text-text-3">{pesos(c.totalCents / 100)}</span>
                  )}
                </span>
                <EstadoBadge c={c} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {abierta && (
        <CotizacionDialog
          existente={abierta === "nueva" ? undefined : abierta}
          inicial={{ ...desdeFicha(ficha), contactId, nombre: nombre.slice(0, 80), telefono: telefono ? `+${telefono}` : "" }}
          onClose={() => setAbierta(null)}
          onChanged={() => void cargar()}
        />
      )}
    </section>
  );
}
