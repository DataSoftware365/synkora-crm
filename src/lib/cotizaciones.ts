import { z } from "zod";

/**
 * Cotizaciones — parte pura (sin base ni red): la usan la pantalla, la API y
 * las pruebas.
 *
 * El CRM NO arma el PDF ni manda el correo: eso lo hacen la hoja y los flujos
 * de n8n del negocio. Aquí vive qué lleva una cotización, qué le falta para
 * salir y cómo se lee lo que la hoja contesta.
 */

export const TIPOS = ["venta", "toner", "reparacion", "alquiler", "propuesta"] as const;
export type TipoCotizacion = (typeof TIPOS)[number];

export const TIPO_LABEL: Record<TipoCotizacion, string> = {
  venta: "Venta",
  toner: "Tóner",
  reparacion: "Reparación",
  alquiler: "Alquiler",
  propuesta: "Propuesta de varios equipos",
};

/** El valor de la columna «Servicio» de la hoja. */
export const SERVICIO_HOJA: Record<TipoCotizacion, string> = {
  venta: "Venta",
  toner: "Tóner",
  reparacion: "Reparación",
  alquiler: "Alquiler",
  propuesta: "Propuesta",
};

export const ESTADOS = [
  "borrador",
  "previa_pedida",
  "previa_lista",
  "envio_pedido",
  "enviada",
  "error",
] as const;
export type EstadoCotizacion = (typeof ESTADOS)[number];

export const ESTADO_LABEL: Record<EstadoCotizacion, string> = {
  borrador: "Borrador",
  previa_pedida: "Preparando vista previa",
  previa_lista: "Vista previa lista",
  envio_pedido: "Enviando",
  enviada: "Enviada",
  error: "Necesita revisión",
};

/** Estados en los que se espera respuesta de la hoja. */
export const EN_CAMINO: readonly EstadoCotizacion[] = ["previa_pedida", "envio_pedido"];
/** Desde aquí se puede editar, pedir vista previa o enviar. */
export const EDITABLES: readonly EstadoCotizacion[] = ["borrador", "previa_lista", "error"];

/** Solo para el cálculo en pantalla: el total que vale es el de la hoja. */
export const IVA = 0.19;

const dinero = z.number().min(0).max(100_000_000_000);

export const lineaSchema = z.object({
  modalidad: z.enum(["comprar", "alquilar"]),
  equipo: z.string().trim().max(120),
  cantidad: z.number().int().min(1).max(999),
  /** Precio unitario o canon mensual, en pesos y sin IVA. */
  precio: dinero.nullable(),
  incluyeClics: z.boolean().optional(),
  clicsIncluidos: z.number().int().min(0).max(10_000_000).nullable().optional(),
  clicBn: dinero.nullable().optional(),
  clicColor: dinero.nullable().optional(),
  escaneo: dinero.nullable().optional(),
});
export type LineaCotizacion = z.infer<typeof lineaSchema>;

export const cotizacionSchema = z.object({
  contactId: z.string().min(1).nullish(),
  tipo: z.enum(TIPOS),
  nombre: z.string().trim().min(1, "Falta el nombre").max(80),
  empresa: z.string().trim().max(200).default(""),
  telefono: z.string().trim().max(40).default(""),
  correo: z.string().trim().toLowerCase().max(120).default(""),
  municipio: z.string().trim().max(80).default(""),
  autorizaDatos: z.boolean().default(false),
  lineas: z.array(lineaSchema).min(1).max(10),
  /** Solo alquiler. */
  plazoMeses: z.number().int().min(1).max(120).nullable().default(null),
  /** Solo propuesta: el cliente elige una, o se suman. */
  presentacion: z.enum(["opciones", "pedido"]).default("opciones"),
  parrafo: z.string().trim().max(1500).default(""),
  notas: z.string().trim().max(1500).default(""),
});
export type CotizacionInput = z.infer<typeof cotizacionSchema>;

/** Lo que llegó con la solicitud de la web; se enseña, no se edita. */
export type SolicitudWeb = {
  mensaje: string;
  pagina: string;
  fuente: string;
  copiasMes: string;
  condicion: string;
  tipoEquipo: string;
  marca: string;
  sitioWeb: string;
  etiqueta: string;
};

export type CotizacionDto = Omit<CotizacionInput, "contactId"> & {
  id: string;
  contactId: string | null;
  estado: EstadoCotizacion;
  origen: "manual" | "web";
  numero: string | null;
  totalCents: number | null;
  detalle: string | null;
  solicitud: SolicitudWeb | null;
  creadaEn: string;
  enviadaEn: string | null;
};

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Lo que falta para pedir la vista previa o enviar, en palabras del vendedor.
 * Mismo criterio que la hoja: si algo se escapa, ella también lo rechaza.
 */
export function faltantes(c: CotizacionInput): string[] {
  const f: string[] = [];
  if (!c.nombre.trim()) f.push("el nombre");
  if (!CORREO.test(c.correo)) f.push("un correo válido");
  if (!c.autorizaDatos) f.push("la autorización de datos del cliente");
  const varias = c.lineas.length > 1;
  c.lineas.forEach((l, i) => {
    const de = varias ? ` del equipo ${i + 1}` : "";
    const alquila = esAlquiler(c.tipo, l);
    if (!l.equipo.trim()) f.push(varias ? `el nombre${de}` : "el equipo");
    if (!l.precio) f.push(alquila ? `el canon mensual${de}` : `el precio${de}`);
    if (c.tipo === "alquiler") {
      if (!l.clicsIncluidos) f.push("los clics incluidos");
      if (!l.clicBn) f.push("el costo por clic en blanco y negro");
    }
  });
  return f;
}

export function esAlquiler(tipo: TipoCotizacion, l: { modalidad: string }): boolean {
  return tipo === "alquiler" || (tipo === "propuesta" && l.modalidad === "alquilar");
}

export const MAX_EQUIPOS = 10;

/**
 * Suma otro equipo. Venta y alquiler llevan uno solo, así que la cotización
 * pasa a propuesta y lo ya escrito conserva su modalidad.
 */
export function agregarEquipo(
  c: Pick<CotizacionInput, "tipo" | "lineas">,
): Pick<CotizacionInput, "tipo" | "lineas"> {
  if (c.lineas.length >= MAX_EQUIPOS) return { tipo: c.tipo, lineas: c.lineas };
  const lineas = c.lineas.map((l) => ({
    ...l,
    modalidad: esAlquiler(c.tipo, l) ? ("alquilar" as const) : ("comprar" as const),
  }));
  return {
    tipo: "propuesta",
    lineas: [...lineas, { modalidad: "comprar", equipo: "", cantidad: 1, precio: null }],
  };
}

export function subtotalLinea(l: LineaCotizacion): number {
  return (l.precio ?? 0) * l.cantidad;
}

/**
 * Total con IVA en centavos. `null` cuando sumar sería mentir: opciones para
 * que el cliente elija una, o compras mezcladas con canon mensual.
 */
export function totalCents(c: Pick<CotizacionInput, "tipo" | "lineas" | "presentacion">): number | null {
  if (c.tipo === "propuesta") {
    if (c.presentacion === "opciones" && c.lineas.length > 1) return null;
    if (new Set(c.lineas.map((l) => l.modalidad)).size > 1) return null;
  }
  const base = c.lineas.reduce((a, l) => a + subtotalLinea(l), 0);
  return base > 0 ? Math.round(base * (1 + IVA)) * 100 : null;
}

/** ¿El total es de cada mes? */
export function esMensual(c: Pick<CotizacionInput, "tipo" | "lineas">): boolean {
  return c.lineas.length > 0 && c.lineas.every((l) => esAlquiler(c.tipo, l));
}

export function pesos(n: number): string {
  return `$ ${Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** «1.250.000», «$ 1.250.000» o «25,5» → número. Vacío o sin cifras → null. */
export function leerPesos(texto: string): number | null {
  const limpio = texto.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpio || limpio === ".") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

export type FilaHoja = {
  numero?: string | null;
  estadoEnvio?: string | null;
  total?: number | null;
};

export type Lectura =
  | { estado: "esperar" }
  | { estado: "previa_lista"; detalle: string }
  | { estado: "enviada"; numero: string | null; total: number | null }
  | { estado: "error"; detalle: string };

/**
 * Traduce la columna «Estado de envío» de la hoja. Lo que no se reconoce se
 * espera: declarar enviada una cotización por adivinar es el peor error aquí.
 */
export function leerEstadoHoja(pedida: EstadoCotizacion, fila: FilaHoja): Lectura {
  const t = (fila.estadoEnvio ?? "").trim();
  if (/^enviada\b/i.test(t)) {
    const total = typeof fila.total === "number" && fila.total > 0 ? fila.total : null;
    return { estado: "enviada", numero: fila.numero?.trim() || null, total };
  }
  if (/^error: reintentando/i.test(t)) return { estado: "esperar" };
  if (/^(error|falta)\b/i.test(t)) return { estado: "error", detalle: t.slice(0, 400) };
  if (pedida === "previa_pedida" && /^vista previa enviada/i.test(t)) {
    return { estado: "previa_lista", detalle: t.slice(0, 400) };
  }
  return { estado: "esperar" };
}

/** Teléfono de un formulario web → dígitos con código de país (Colombia). */
export function telefonoColombia(texto: string): string | null {
  const d = texto.replace(/\D/g, "");
  if (d.length === 10) return `57${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

const texto = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/^'/, "")
    .trim()
    .slice(0, max);

/** La fila que arma el flujo «Contactos» de n8n → una cotización en borrador. */
export function desdeFormularioWeb(
  fila: Record<string, unknown>,
  lineas: Record<string, unknown>[] = []
): { fecha: string; input: CotizacionInput; solicitud: SolicitudWeb } {
  const servicio = texto(fila["Servicio"], 40);
  const tipo = TIPOS.find((t) => SERVICIO_HOJA[t] === servicio) ?? "venta";
  const linea = (l: Record<string, unknown>): LineaCotizacion => ({
    modalidad: /^alquil/i.test(texto(l["Modalidad"], 20)) || tipo === "alquiler" ? "alquilar" : "comprar",
    equipo: texto(l["Equipo"], 120),
    cantidad: Math.min(999, Math.max(1, Math.trunc(Number(l["Cantidad"])) || 1)),
    precio: null,
  });
  return {
    fecha: texto(fila["Fecha"], 16),
    input: {
      contactId: null,
      tipo,
      nombre: texto(fila["Nombre"], 80) || "Sin nombre",
      empresa: texto(fila["Empresa"], 200),
      telefono: texto(fila["Teléfono"], 40),
      correo: texto(fila["Correo"], 120).toLowerCase(),
      municipio: texto(fila["Municipio"], 80),
      autorizaDatos: texto(fila["Autoriza datos"], 5) === "Sí",
      lineas: lineas.length > 0 ? lineas.slice(0, 10).map(linea) : [linea(fila)],
      plazoMeses: null,
      presentacion: /^pedido/i.test(texto(fila["¿Cómo se presentan?"], 60)) ? "pedido" : "opciones",
      parrafo: "",
      notas: "",
    },
    solicitud: {
      mensaje: texto(fila["Mensaje"], 3000),
      pagina: texto(fila["Página"], 300),
      fuente: texto(fila["Fuente"], 130),
      copiasMes: texto(fila["Copias al mes"], 100),
      condicion: texto(fila["Condición pedida"], 100),
      tipoEquipo: texto(fila["Tipo de equipo"], 100),
      marca: texto(fila["Marca de interés"], 100),
      sitioWeb: texto(fila["Sitio web"], 200),
      etiqueta: texto(fila["Tipo"], 40),
    },
  };
}
