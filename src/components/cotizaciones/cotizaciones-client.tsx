"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, FileText, MessageSquareText, Plus, Search, Trash2 } from "lucide-react";
import {
  EN_CAMINO,
  ESTADO_LABEL,
  TIPO_LABEL,
  esMensual,
  pesos,
  type CotizacionDto,
  type EstadoCotizacion,
} from "@/lib/cotizaciones";
import { useCargar } from "@/components/use-cargar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { CotizacionDialog } from "./cotizacion-dialog";

type Filtro = "todas" | "solicitudes" | "borradores" | "camino" | "enviadas" | "revisar";
const FILTROS: { id: Filtro; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "solicitudes", label: "Solicitudes de la web" },
  { id: "borradores", label: "Borradores" },
  { id: "camino", label: "En camino" },
  { id: "enviadas", label: "Enviadas" },
  { id: "revisar", label: "Necesitan revisión" },
];

function entra(c: CotizacionDto, f: Filtro): boolean {
  switch (f) {
    case "todas":
      return true;
    case "solicitudes":
      return c.origen === "web" && c.estado === "borrador";
    case "borradores":
      return c.origen === "manual" && c.estado === "borrador";
    case "camino":
      return EN_CAMINO.includes(c.estado) || c.estado === "previa_lista";
    case "enviadas":
      return c.estado === "enviada";
    case "revisar":
      return c.estado === "error";
  }
}

const TONO: Record<EstadoCotizacion, "secondary" | "outline" | "success" | "warning"> = {
  borrador: "secondary",
  previa_pedida: "outline",
  previa_lista: "outline",
  envio_pedido: "outline",
  enviada: "success",
  error: "warning",
};

export function EstadoBadge({ c }: { c: CotizacionDto }) {
  return (
    <Badge variant={TONO[c.estado]}>
      {c.origen === "web" && c.estado === "borrador" ? "Solicitud nueva" : ESTADO_LABEL[c.estado]}
    </Badge>
  );
}

const plano = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function CotizacionesClient() {
  const [lista, setLista] = useState<CotizacionDto[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busca, setBusca] = useState("");
  const [abierta, setAbierta] = useState<CotizacionDto | "nueva" | null>(null);
  const [copia, setCopia] = useState<CotizacionDto | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const r = await fetch("/api/cotizaciones").catch(() => null);
    if (!r?.ok) return setFallo(true);
    setFallo(false);
    setLista(((await r.json()) as { cotizaciones: CotizacionDto[] }).cotizaciones);
  }, []);
  useCargar(cargar);

  // Con algo en camino se mira seguido; si no, cada minuto (llegan de la web).
  const camino = lista?.some((c) => EN_CAMINO.includes(c.estado)) ?? false;
  useEffect(() => {
    const t = setInterval(
      () => document.visibilityState === "visible" && void cargar(),
      camino ? 8_000 : 60_000
    );
    return () => clearInterval(t);
  }, [camino, cargar]);

  const visibles = useMemo(() => {
    const q = plano(busca.trim());
    return (lista ?? []).filter(
      (c) =>
        entra(c, filtro) &&
        (!q ||
          plano(
            [c.nombre, c.empresa, c.correo, c.telefono, c.numero, ...c.lineas.map((l) => l.equipo)].join(" ")
          ).includes(q))
    );
  }, [lista, filtro, busca]);

  async function borrar(c: CotizacionDto) {
    if (!window.confirm(`¿Borrar el borrador de ${c.nombre}? No se puede deshacer.`)) return;
    const r = await fetch(`/api/cotizaciones/${c.id}`, { method: "DELETE" }).catch(() => null);
    setAviso(r?.ok ? null : "No se pudo borrar esa cotización.");
    void cargar();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-tight">Cotizaciones</h2>
          <Button size="sm" onClick={() => setAbierta("nueva")}>
            <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} /> Nueva cotización
          </Button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <select
            aria-label="Filtrar cotizaciones"
            className="h-9 rounded-md border border-input bg-card px-2 text-sm"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value as Filtro)}
          >
            {FILTROS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
                {lista && f.id !== "todas" ? ` (${lista.filter((c) => entra(c, f.id)).length})` : ""}
              </option>
            ))}
          </select>
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Buscar cotización"
              placeholder="Buscar cliente, número o equipo…"
              className="w-full pl-8 sm:w-72"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {(aviso || fallo) && (
          <p role="alert" className="mb-3 text-[13px] text-danger-text">
            {aviso ?? "No se pudieron cargar las cotizaciones. Se intenta de nuevo solo."}
          </p>
        )}
        {lista === null ? null : visibles.length === 0 ? (
          <EmptyState
            icon={lista.length === 0 ? FileText : Search}
            className="h-full"
            title={lista.length === 0 ? "Sin cotizaciones" : "Sin resultados"}
            description={
              lista.length === 0
                ? "Cree una aquí o con el botón Cotizar del chat. Las solicitudes de la web también llegan a esta lista."
                : "Ninguna cotización coincide con ese filtro."
            }
          />
        ) : (
          <ul className="space-y-2">
            {visibles.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-3 sm:flex-nowrap sm:px-4"
              >
                <button
                  type="button"
                  className="min-w-[60%] flex-1 text-left sm:min-w-0"
                  onClick={() => setAbierta(c)}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{c.nombre}</span>
                    {c.empresa && <span className="truncate text-xs text-text-3">{c.empresa}</span>}
                    <EstadoBadge c={c} />
                    {c.numero && <Badge variant="outline">{c.numero}</Badge>}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {TIPO_LABEL[c.tipo]} ·{" "}
                    {c.lineas.map((l) => l.equipo).filter(Boolean).join(", ") || "Sin equipo"} ·{" "}
                    {new Date(c.enviadaEn ?? c.creadaEn).toLocaleDateString("es-CO", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                  {c.estado === "error" && c.detalle && (
                    <span className="mt-0.5 block text-xs text-warning-text">{c.detalle}</span>
                  )}
                </button>
                <span className="ml-auto shrink-0 text-sm font-medium tabular-nums">
                  {c.totalCents === null ? "" : pesos(c.totalCents / 100)}
                  {c.totalCents !== null && esMensual(c) ? " /mes" : ""}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {c.contactId && (
                    <Link href={`/inbox?contact=${c.contactId}`}>
                      <Button variant="ghost" size="icon" aria-label="Abrir conversación">
                        <MessageSquareText className="h-4 w-4" />
                      </Button>
                    </Link>
                  )}
                  <Button variant="ghost" size="icon" aria-label="Duplicar" onClick={() => setCopia(c)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  {c.estado === "borrador" && (
                    <Button variant="ghost" size="icon" aria-label="Borrar" onClick={() => void borrar(c)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {abierta && (
        <CotizacionDialog
          existente={abierta === "nueva" ? undefined : abierta}
          onClose={() => setAbierta(null)}
          onChanged={() => void cargar()}
        />
      )}
      {copia && (
        <CotizacionDialog
          inicial={{
            contactId: copia.contactId,
            tipo: copia.tipo,
            nombre: copia.nombre,
            empresa: copia.empresa,
            telefono: copia.telefono,
            correo: copia.correo,
            municipio: copia.municipio,
            autorizaDatos: copia.autorizaDatos,
            lineas: copia.lineas,
            plazoMeses: copia.plazoMeses,
            presentacion: copia.presentacion,
            parrafo: copia.parrafo,
          }}
          onClose={() => setCopia(null)}
          onChanged={() => void cargar()}
        />
      )}
    </div>
  );
}
