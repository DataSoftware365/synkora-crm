"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  EDITABLES,
  ESTADO_LABEL,
  MAX_EQUIPOS,
  TIPOS,
  TIPO_LABEL,
  agregarEquipo,
  esAlquiler,
  esMensual,
  faltantes,
  leerPesos,
  pesos,
  totalCents,
  type CotizacionDto,
  type CotizacionInput,
  type LineaCotizacion,
  type TipoCotizacion,
} from "@/lib/cotizaciones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const LINEA: LineaCotizacion = { modalidad: "comprar", equipo: "", cantidad: 1, precio: null };

export function cotizacionVacia(prev: Partial<CotizacionInput> = {}): CotizacionInput {
  return {
    contactId: null,
    tipo: "venta",
    nombre: "",
    empresa: "",
    telefono: "",
    correo: "",
    municipio: "",
    autorizaDatos: false,
    lineas: [{ ...LINEA }],
    plazoMeses: null,
    presentacion: "opciones",
    parrafo: "",
    notas: "",
    ...prev,
  };
}

function aInput(c: CotizacionDto): CotizacionInput {
  return {
    contactId: c.contactId,
    tipo: c.tipo,
    nombre: c.nombre,
    empresa: c.empresa,
    telefono: c.telefono,
    correo: c.correo,
    municipio: c.municipio,
    autorizaDatos: c.autorizaDatos,
    lineas: c.lineas,
    plazoMeses: c.plazoMeses,
    presentacion: c.presentacion,
    parrafo: c.parrafo,
    notas: c.notas,
  };
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[13px] font-medium">{label}</span>
      {children}
    </label>
  );
}

const SELECT = "h-9 w-full rounded-md border border-input bg-card px-2 text-sm";

/** Guarda lo tecleado tal cual y entrega el número: «25,5» se puede escribir. */
function Pesos({
  value,
  onChange,
  label,
}: {
  value: number | null | undefined;
  onChange: (n: number | null) => void;
  label: string;
}) {
  const [texto, setTexto] = useState(
    value === null || value === undefined ? "" : String(value).replace(".", ",")
  );
  return (
    <Campo label={label}>
      <Input
        inputMode="decimal"
        value={texto}
        placeholder="$"
        onChange={(e) => {
          setTexto(e.target.value);
          onChange(leerPesos(e.target.value));
        }}
        onBlur={() => {
          const n = leerPesos(texto);
          if (n !== null && Number.isInteger(n)) setTexto(pesos(n).slice(2));
        }}
      />
    </Campo>
  );
}

export function CotizacionDialog({
  inicial,
  existente,
  onClose,
  onChanged,
}: {
  inicial?: Partial<CotizacionInput>;
  existente?: CotizacionDto;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [guardada, setGuardada] = useState<CotizacionDto | null>(existente ?? null);
  const [c, setC] = useState<CotizacionInput>(() =>
    existente ? aInput(existente) : cotizacionVacia(inicial)
  );
  const [sucia, setSucia] = useState(!existente);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [equipos, setEquipos] = useState<string[]>([]);

  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/cotizaciones/equipos").catch(() => null);
      if (r?.ok) setEquipos(((await r.json()) as { equipos: string[] }).equipos);
    })();
  }, []);

  const editable = !guardada || EDITABLES.includes(guardada.estado);
  const falta = useMemo(() => faltantes(c), [c]);
  const total = totalCents(c);
  const solicitud = guardada?.solicitud;

  function poner(patch: Partial<CotizacionInput>) {
    setC((p) => ({ ...p, ...patch }));
    setSucia(true);
    setConfirmar(false);
  }
  function linea(i: number, patch: Partial<LineaCotizacion>) {
    poner({ lineas: c.lineas.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  }
  function cambiarTipo(tipo: TipoCotizacion) {
    const lineas = tipo === "propuesta" ? c.lineas : c.lineas.slice(0, 1);
    poner({
      tipo,
      lineas:
        tipo === "propuesta"
          ? lineas
          : lineas.map((l) => ({ ...l, modalidad: tipo === "alquiler" ? "alquilar" : "comprar" })),
    });
  }

  async function pedir(url: string, method: string, body?: unknown): Promise<CotizacionDto | null> {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      cotizacion?: CotizacionDto;
      error?: { message?: string };
    } | null;
    if (!res?.ok || !data?.cotizacion) {
      setError(data?.error?.message ?? "No se pudo guardar. Revise su conexión.");
      return null;
    }
    return data.cotizacion;
  }

  async function guardar(): Promise<CotizacionDto | null> {
    if (guardada && !sucia) return guardada;
    const r = guardada
      ? await pedir(`/api/cotizaciones/${guardada.id}`, "PUT", c)
      : await pedir("/api/cotizaciones", "POST", c);
    if (r) {
      setGuardada(r);
      setSucia(false);
      onChanged();
    }
    return r;
  }

  async function accion(modo: "guardar" | "previa" | "enviar") {
    setOcupado(true);
    setError(null);
    const g = await guardar();
    if (g && modo !== "guardar") {
      const r = await pedir(`/api/cotizaciones/${g.id}/enviar`, "POST", { modo });
      if (r) {
        onChanged();
        onClose();
        return;
      }
    } else if (g) {
      onClose();
      return;
    }
    setConfirmar(false);
    setOcupado(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cotización"
        className="flex max-h-full w-full max-w-2xl flex-col rounded-lg border bg-popover shadow-xl"
      >
        <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
          <h3 className="font-semibold">
            {guardada?.numero ?? (guardada ? "Cotización" : "Nueva cotización")}
            {guardada && (
              <span className="ml-2 text-xs font-normal text-text-3">
                {ESTADO_LABEL[guardada.estado]}
              </span>
            )}
          </h3>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cerrar
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={!editable || ocupado} className="space-y-4 p-5">
          {guardada?.detalle && (
            <p
              className={
                guardada.estado === "error"
                  ? "rounded-md border border-warning-soft bg-warning-tint px-3 py-2 text-[13px] text-warning-text"
                  : "rounded-md border bg-subtle px-3 py-2 text-[13px] text-text-2"
              }
            >
              {guardada.detalle}
            </p>
          )}
          {solicitud && (
            <div className="rounded-md border bg-subtle px-3 py-2 text-[13px]">
              <p className="kicker mb-1">Lo que pidió en la web</p>
              <p className="whitespace-pre-wrap break-words">{solicitud.mensaje || "Sin mensaje"}</p>
              <p className="mt-1 text-xs text-text-3">
                {[
                  solicitud.condicion && `Condición: ${solicitud.condicion}`,
                  solicitud.copiasMes && `Copias al mes: ${solicitud.copiasMes}`,
                  solicitud.tipoEquipo,
                  solicitud.marca,
                  solicitud.fuente && `Llegó por ${solicitud.fuente}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          )}

          <Campo label="Qué se cotiza">
            <select
              className={SELECT}
              value={c.tipo}
              onChange={(e) => cambiarTipo(e.target.value as TipoCotizacion)}
            >
              {TIPOS.map((t) => (
                <option key={t} value={t}>
                  {TIPO_LABEL[t]}
                </option>
              ))}
            </select>
          </Campo>

          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="Nombre">
              <Input value={c.nombre} maxLength={80} onChange={(e) => poner({ nombre: e.target.value })} />
            </Campo>
            <Campo label="Empresa">
              <Input value={c.empresa} onChange={(e) => poner({ empresa: e.target.value })} />
            </Campo>
            <Campo label="Correo">
              <Input type="email" value={c.correo} onChange={(e) => poner({ correo: e.target.value })} />
            </Campo>
            <Campo label="Teléfono">
              <Input value={c.telefono} onChange={(e) => poner({ telefono: e.target.value })} />
            </Campo>
            <Campo label="Municipio">
              <Input value={c.municipio} onChange={(e) => poner({ municipio: e.target.value })} />
            </Campo>
            {c.tipo === "alquiler" && (
              <Campo label="Plazo en meses">
                <Input
                  type="number"
                  min={1}
                  value={c.plazoMeses ?? ""}
                  onChange={(e) => poner({ plazoMeses: Number(e.target.value) || null })}
                />
              </Campo>
            )}
            {c.tipo === "propuesta" && (
              <Campo label="Cómo se presentan">
                <select
                  className={SELECT}
                  value={c.presentacion}
                  onChange={(e) => poner({ presentacion: e.target.value as "opciones" | "pedido" })}
                >
                  <option value="opciones">Opciones: el cliente elige una</option>
                  <option value="pedido">Pedido: se suman</option>
                </select>
              </Campo>
            )}
          </div>

          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              className="mt-0.5 accent-primary"
              checked={c.autorizaDatos}
              onChange={(e) => poner({ autorizaDatos: e.target.checked })}
            />
            El cliente autorizó usar sus datos para enviarle la cotización
          </label>

          <datalist id="cot-equipos">
            {equipos.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>

          {c.lineas.map((l, i) => {
            const alquila = esAlquiler(c.tipo, l);
            return (
              <div key={i} className="space-y-3 rounded-md border p-3">
                {c.tipo === "propuesta" && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="kicker">Equipo {i + 1}</span>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Modalidad del equipo ${i + 1}`}
                        className="h-8 rounded-md border border-input bg-card px-2 text-sm"
                        value={l.modalidad}
                        onChange={(e) =>
                          linea(i, { modalidad: e.target.value as LineaCotizacion["modalidad"] })
                        }
                      >
                        <option value="comprar">Comprar</option>
                        <option value="alquilar">Alquilar</option>
                      </select>
                      {/* Solo la última: quitar una del medio correría los
                          textos de precio ya escritos a otra línea. */}
                      {c.lineas.length > 1 && i === c.lineas.length - 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Quitar equipo ${i + 1}`}
                          onClick={() => poner({ lineas: c.lineas.slice(0, -1) })}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                <Campo label="Equipo o producto">
                  <Input
                    list="cot-equipos"
                    value={l.equipo}
                    maxLength={120}
                    onChange={(e) => linea(i, { equipo: e.target.value })}
                  />
                </Campo>
                <div className="grid grid-cols-2 gap-3">
                  <Campo label="Cantidad">
                    <Input
                      type="number"
                      min={1}
                      value={l.cantidad || ""}
                      onChange={(e) =>
                        linea(i, { cantidad: Math.max(0, Math.trunc(Number(e.target.value)) || 0) })
                      }
                      onBlur={() => l.cantidad < 1 && linea(i, { cantidad: 1 })}
                    />
                  </Campo>
                  <Pesos
                    label={alquila ? "Canon mensual sin IVA" : "Precio unitario sin IVA"}
                    value={l.precio}
                    onChange={(precio) => linea(i, { precio })}
                  />
                  {alquila && (
                    <>
                      <Campo label="Clics incluidos al mes">
                        <Input
                          inputMode="numeric"
                          value={l.clicsIncluidos ?? ""}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(/\D/g, "")) || null;
                            linea(i, { clicsIncluidos: n, incluyeClics: n !== null });
                          }}
                        />
                      </Campo>
                      <Pesos label="Clic blanco y negro" value={l.clicBn} onChange={(clicBn) => linea(i, { clicBn })} />
                      <Pesos label="Clic color" value={l.clicColor} onChange={(clicColor) => linea(i, { clicColor })} />
                      <Pesos label="Escaneo" value={l.escaneo} onChange={(escaneo) => linea(i, { escaneo })} />
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {c.lineas.length < MAX_EQUIPOS && (
            <div className="space-y-1">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => poner(agregarEquipo(c))}
              >
                <Plus className="mr-1.5 h-4 w-4" /> Agregar otro equipo
              </Button>
              {c.tipo !== "propuesta" && (
                <p className="text-xs text-muted-foreground">
                  Puede ser otro modelo, para comprar o alquilar. La cotización pasa a ser una propuesta.
                </p>
              )}
            </div>
          )}

          <Campo label="Párrafo para la cotización (opcional)">
            <Textarea rows={3} value={c.parrafo} onChange={(e) => poner({ parrafo: e.target.value })} />
          </Campo>
          <Campo label="Notas internas (el cliente no las ve)">
            <Textarea rows={2} value={c.notas} onChange={(e) => poner({ notas: e.target.value })} />
          </Campo>
        </fieldset>
        </div>

        <footer className="space-y-2 border-t px-5 py-3">
          <p className="text-sm">
            {total === null ? (
              <span className="text-text-3">
                {c.lineas.some((l) => l.precio === null)
                  ? "El total sale al poner el precio"
                  : "Sin un total único: cada equipo lleva el suyo"}
              </span>
            ) : (
              <>
                Total con IVA: <strong>{pesos(total / 100)}</strong>
                {esMensual(c) && " al mes"}
              </>
            )}
          </p>
          {editable && falta.length > 0 && (
            <p className="text-xs text-text-3">Para enviarla falta {falta.join(", ")}.</p>
          )}
          {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
          {editable &&
            (confirmar ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto text-[13px]">
                  Se envía a <strong>{c.correo}</strong>
                </span>
                <Button variant="ghost" disabled={ocupado} onClick={() => setConfirmar(false)}>
                  Volver
                </Button>
                <Button disabled={ocupado} onClick={() => void accion("enviar")}>
                  {ocupado ? "Enviando…" : "Sí, enviar al cliente"}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="ghost"
                  disabled={ocupado || !c.nombre.trim()}
                  onClick={() => void accion("guardar")}
                >
                  Guardar borrador
                </Button>
                <Button
                  variant="secondary"
                  disabled={ocupado || falta.length > 0}
                  onClick={() => void accion("previa")}
                >
                  Vista previa
                </Button>
                <Button disabled={ocupado || falta.length > 0} onClick={() => setConfirmar(true)}>
                  Enviar
                </Button>
              </div>
            ))}
        </footer>
      </div>
    </div>
  );
}
