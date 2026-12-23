import { and, asc, desc, eq, inArray, lt, or, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  EDITABLES,
  EN_CAMINO,
  desdeFormularioWeb,
  faltantes,
  leerEstadoHoja,
  telefonoColombia,
  totalCents,
  type CotizacionDto,
  type CotizacionInput,
} from "@/lib/cotizaciones";
import { normalizeMx } from "@/lib/meta/client";
import { getBranding } from "@/server/branding";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { equiposDeLaHoja, estadoEnHoja, guardarEnHoja } from "@/server/cotizaciones/cliente";

type Quote = typeof schema.quote.$inferSelect;
export type Resultado<T> =
  | { ok: true; valor: T }
  | { ok: false; status: number; code: string; mensaje: string };

/** La hoja y sus flujos trabajan en esta zona. */
const ZONA = "America/Bogota";
/** Sin noticias en este rato, una persona tiene que mirar. */
const LIMITE_MS = 10 * 60_000;
/** Más que la espera de la llamada: dos entregas nunca corren a la vez. */
const REPETIR_MS = 60_000;

const no = (status: number, code: string, mensaje: string) =>
  ({ ok: false, status, code, mensaje }) as const;

export function fechaHoja(d = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: ZONA,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function aDto(q: Quote): CotizacionDto {
  return {
    ...q.data,
    contactId: q.contactId,
    id: q.id,
    estado: q.status,
    origen: q.origin,
    numero: q.number,
    totalCents: q.totalCents,
    detalle: q.detail,
    solicitud: q.request ?? null,
    creadaEn: q.createdAt.toISOString(),
    enviadaEn: q.sentAt?.toISOString() ?? null,
  };
}

const una = (org: string, id: string) =>
  scoped(schema.quote.organizationId, org, eq(schema.quote.id, id));

export async function listar(org: string, contactId?: string): Promise<CotizacionDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.quote)
    .where(
      scoped(
        schema.quote.organizationId,
        org,
        contactId ? eq(schema.quote.contactId, contactId) : undefined
      )
    )
    .orderBy(desc(schema.quote.createdAt))
    .limit(500);
  return rows.map(aDto);
}

async function contactoPropio(org: string, id: string): Promise<boolean> {
  const r = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, org, eq(schema.contact.id, id)))
    .limit(1);
  return r.length > 0;
}

export async function crear(
  org: string,
  userId: string,
  input: CotizacionInput
): Promise<Resultado<CotizacionDto>> {
  if (input.contactId && !(await contactoPropio(org, input.contactId))) {
    return no(404, "not_found", "Ese contacto no existe");
  }
  const ahora = new Date();
  const [row] = await getDb()
    .insert(schema.quote)
    .values({
      id: newId("quote"),
      organizationId: org,
      contactId: input.contactId ?? null,
      data: input,
      totalCents: totalCents(input),
      sheetDate: fechaHoja(),
      createdBy: userId,
      createdAt: ahora,
      // Explícito: `now()` de Postgres trae microsegundos y el candado de
      // `pedir` compara contra lo que JS alcanza a leer.
      updatedAt: ahora,
    })
    .returning();
  return { ok: true, valor: aDto(row!) };
}

export async function editar(
  org: string,
  id: string,
  input: CotizacionInput
): Promise<Resultado<CotizacionDto>> {
  const db = getDb();
  const [actual] = await db.select().from(schema.quote).where(una(org, id)).limit(1);
  if (!actual) return no(404, "not_found", "Esa cotización no existe");
  // El nombre es parte de la referencia en la hoja: cambiarlo después de la
  // primera entrega dejaría huérfanos los equipos de una propuesta.
  if (actual.pushedAt && actual.data.tipo === "propuesta" && input.nombre !== actual.data.nombre) {
    return no(409, "nombre_fijo", "El nombre ya no se puede cambiar: duplique la cotización");
  }
  const [row] = await db
    .update(schema.quote)
    .set({
      data: { ...input, contactId: actual.contactId },
      totalCents: totalCents(input),
      status: "borrador",
      detail: null,
      updatedAt: new Date(),
    })
    .where(and(una(org, id), inArray(schema.quote.status, [...EDITABLES])))
    .returning();
  if (!row) return no(409, "no_editable", "Ya se está enviando o ya se envió");
  return { ok: true, valor: aDto(row) };
}

export async function borrar(org: string, id: string): Promise<Resultado<null>> {
  const r = await getDb()
    .delete(schema.quote)
    .where(
      and(una(org, id), eq(schema.quote.status, "borrador"), isNull(schema.quote.pushedAt))
    )
    .returning({ id: schema.quote.id });
  return r.length > 0
    ? { ok: true, valor: null }
    : no(409, "no_borrable", "Solo se borra un borrador que no ha salido del CRM");
}

/** Pide la vista previa o el envío. El cambio de estado es el candado. */
export async function pedir(
  org: string,
  id: string,
  modo: "previa" | "enviar"
): Promise<Resultado<CotizacionDto>> {
  const db = getDb();
  const [actual] = await db.select().from(schema.quote).where(una(org, id)).limit(1);
  if (!actual) return no(404, "not_found", "Esa cotización no existe");
  const falta = faltantes(actual.data);
  if (falta.length > 0) return no(422, "incompleta", `Falta ${falta.join(", ")}`);
  const ahora = new Date();
  const [row] = await db
    .update(schema.quote)
    .set({
      status: modo === "previa" ? "previa_pedida" : "envio_pedido",
      detail: null,
      pushPending: true,
      pushedAt: ahora,
      requestedAt: ahora,
      updatedAt: ahora,
    })
    // `updatedAt` en la condición: si alguien la editó entre la lectura y
    // aquí, no sale una versión que nadie validó.
    .where(
      and(
        una(org, id),
        inArray(schema.quote.status, [...EDITABLES]),
        eq(schema.quote.updatedAt, actual.updatedAt)
      )
    )
    .returning();
  if (!row) return no(409, "en_camino", "Cambió mientras tanto o ya se está enviando: recargue");
  return { ok: true, valor: aDto(await entregar(row)) };
}

async function guardar(q: Quote, set: Partial<typeof schema.quote.$inferInsert>): Promise<Quote> {
  const [row] = await getDb()
    .update(schema.quote)
    .set({ ...set, updatedAt: new Date() })
    // Solo si sigue en el mismo pedido.
    .where(and(una(q.organizationId, q.id), eq(schema.quote.status, q.status)))
    .returning();
  return row ?? q;
}

async function entregar(q: Quote): Promise<Quote> {
  const r = await guardarEnHoja({
    id: q.id,
    sheetDate: q.sheetDate,
    modo: q.status === "envio_pedido" ? "enviar" : "previa",
    data: q.data,
  });
  if (r.tipo === "ok") return r.datos.repetir ? q : guardar(q, { pushPending: false });
  if (r.tipo === "rechazo") {
    return guardar(q, { status: "error", detail: r.mensaje, pushPending: false });
  }
  console.warn(`[cotizaciones] ${q.id}: ${r.mensaje}; se repite en un minuto`);
  return q;
}

let vuelta: Promise<void> | null = null;

/** Repite entregas sin respuesta y lee en qué van las demás. Nunca dos a la vez. */
export function sincronizar(): Promise<void> {
  vuelta ??= darVuelta().finally(() => {
    vuelta = null;
  });
  return vuelta;
}

let ultima = 0;

/** Una vuelta en segundo plano, a lo sumo cada 5 segundos. */
export function sincronizarPronto(): void {
  if (Date.now() - ultima < 5_000) return;
  ultima = Date.now();
  sincronizar().catch((err) => console.error("[cotizaciones]", (err as Error).message));
}

async function darVuelta(): Promise<void> {
  const db = getDb();
  const enCamino = await db
    .select()
    .from(schema.quote)
    .where(inArray(schema.quote.status, [...EN_CAMINO]))
    .orderBy(asc(schema.quote.requestedAt))
    .limit(50);
  if (enCamino.length === 0) return;

  const ahora = Date.now();
  for (const q of enCamino.filter((x) => x.pushPending)) {
    if (ahora - (q.requestedAt?.getTime() ?? 0) > LIMITE_MS) {
      await guardar(q, {
        status: "error",
        pushPending: false,
        detail: "n8n no respondió en 10 minutos. Revise en la hoja si alcanzó a salir antes de repetir.",
      });
      continue;
    }
    const [tomada] = await db
      .update(schema.quote)
      .set({ pushedAt: new Date() })
      .where(
        and(
          una(q.organizationId, q.id),
          eq(schema.quote.status, q.status),
          eq(schema.quote.pushPending, true),
          or(isNull(schema.quote.pushedAt), lt(schema.quote.pushedAt, new Date(ahora - REPETIR_MS)))
        )
      )
      .returning();
    if (tomada) await entregar(tomada);
  }

  const porLeer = enCamino.filter((x) => !x.pushPending);
  if (porLeer.length === 0) return;
  const r = await estadoEnHoja(porLeer.map((q) => q.id));
  for (const q of porLeer) {
    const fila = r.tipo === "ok" ? r.datos.cotizaciones?.[q.id] : undefined;
    const lectura = fila ? leerEstadoHoja(q.status, fila) : ({ estado: "esperar" } as const);
    if (lectura.estado === "enviada") {
      const total = lectura.total === null ? q.totalCents : Math.round(lectura.total * 100);
      const row = await guardar(q, {
        status: "enviada",
        number: lectura.numero,
        totalCents: total,
        detail: null,
        sentAt: new Date(),
      });
      if (row.status === "enviada") {
        await avanzarTrato(row).catch((err) =>
          console.warn(`[cotizaciones] no se movió el trato: ${(err as Error).message}`)
        );
      }
    } else if (lectura.estado !== "esperar") {
      await guardar(q, { status: lectura.estado, detail: lectura.detalle });
    } else if (ahora - (q.requestedAt?.getTime() ?? 0) > LIMITE_MS) {
      await guardar(q, {
        status: "error",
        detail: `La hoja no confirmó en 10 minutos${fila?.estadoEnvio ? ` (dice «${fila.estadoEnvio.slice(0, 120)}»)` : ""}. Revísela antes de repetir.`,
      });
    }
  }
}

/** Al enviarse, el trato pasa a «Cotizado» y toma su valor. Solo hacia adelante. */
async function avanzarTrato(q: Quote): Promise<void> {
  if (!q.contactId) return;
  const db = getDb();
  const etapas = await db
    .select()
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, q.organizationId));
  const destino = etapas.find((e) => e.kind === "open" && /^cotizad[oa]/i.test(e.name.trim()));
  const [lead] = await db
    .select()
    .from(schema.lead)
    .where(
      scoped(schema.lead.organizationId, q.organizationId, eq(schema.lead.contactId, q.contactId))
    )
    .limit(1);
  const actual = etapas.find((e) => e.id === lead?.stageId);
  if (!lead || !actual || actual.kind !== "open") return;
  const extra =
    q.totalCents === null
      ? {}
      : { amountCents: q.totalCents, currency: (await getBranding(q.organizationId)).currency };
  await moveLeadToStage({
    organizationId: q.organizationId,
    leadId: lead.id,
    toStageId: destino && destino.position > actual.position ? destino.id : actual.id,
    actorUserId: q.createdBy,
    source: "sistema",
    extra,
  });
}

/** Una solicitud del formulario de la web: contacto, trato y borrador. */
export async function recibirDeLaWeb(
  org: string,
  fila: Record<string, unknown>,
  lineas: Record<string, unknown>[]
): Promise<{ id: string; nueva: boolean }> {
  const { fecha, input, solicitud } = desdeFormularioWeb(fila, lineas);
  const db = getDb();
  const phone = telefonoColombia(input.telefono);
  let contactId: string | null = null;
  if (phone) {
    const waIdentity = normalizeMx(phone);
    const [nuevo] = await db
      .insert(schema.contact)
      .values({
        id: newId("contact"),
        organizationId: org,
        name: input.nombre,
        phone: waIdentity,
        waIdentity,
        source: "organico",
      })
      .onConflictDoNothing({
        target: [
          schema.contact.organizationId,
          schema.contact.channel,
          schema.contact.waIdentity,
        ],
      })
      .returning({ id: schema.contact.id });
    contactId =
      nuevo?.id ??
      (
        await db
          .select({ id: schema.contact.id })
          .from(schema.contact)
          .where(
            scoped(
              schema.contact.organizationId,
              org,
              and(eq(schema.contact.channel, "whatsapp"), eq(schema.contact.waIdentity, waIdentity))
            )
          )
          .limit(1)
      )[0]?.id ??
      null;
    if (contactId) await createLeadForContact({ organizationId: org, contactId });
  }
  const externalKey = [fecha, input.nombre, input.correo, input.telefono.replace(/\D/g, "")].join("|");
  const id = newId("quote");
  const [row] = await db
    .insert(schema.quote)
    .values({
      id,
      organizationId: org,
      contactId,
      origin: "web",
      data: { ...input, contactId },
      request: solicitud,
      sheetDate: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(fecha) ? fecha : fechaHoja(),
      externalKey,
      updatedAt: new Date(),
    })
    .onConflictDoNothing({ target: [schema.quote.organizationId, schema.quote.externalKey] })
    .returning({ id: schema.quote.id });
  if (row) return { id: row.id, nueva: true };
  const [ya] = await db
    .select({ id: schema.quote.id })
    .from(schema.quote)
    .where(scoped(schema.quote.organizationId, org, eq(schema.quote.externalKey, externalKey)))
    .limit(1);
  return { id: ya?.id ?? id, nueva: false };
}

let equipos: { at: number; lista: string[] } | null = null;

/** Los equipos de la hoja, para sugerirlos al escribir. Si n8n falla, vacío. */
export async function listaDeEquipos(): Promise<string[]> {
  if (equipos && Date.now() - equipos.at < 5 * 60_000) return equipos.lista;
  const r = await equiposDeLaHoja();
  if (r.tipo !== "ok" || !Array.isArray(r.datos.equipos)) return equipos?.lista ?? [];
  equipos = { at: Date.now(), lista: r.datos.equipos.map(String).slice(0, 1000) };
  return equipos.lista;
}
