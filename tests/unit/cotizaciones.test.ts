import { describe, expect, it } from "vitest";
import {
  MAX_EQUIPOS,
  agregarEquipo,
  cotizacionSchema,
  desdeFormularioWeb,
  faltantes,
  leerEstadoHoja,
  leerPesos,
  telefonoColombia,
  totalCents,
  type CotizacionInput,
} from "@/lib/cotizaciones";
import { appNavGroups } from "@/lib/nav";

const linea = { modalidad: "comprar" as const, equipo: "Ricoh IM 430", cantidad: 2, precio: 15_000_000 };
const c = (p: Partial<CotizacionInput> = {}): CotizacionInput =>
  cotizacionSchema.parse({
    tipo: "venta",
    nombre: "Ana",
    correo: "ana@example.com",
    autorizaDatos: true,
    lineas: [linea],
    ...p,
  });

describe("qué falta para enviar", () => {
  it("completa no falta nada; sin autorización, correo ni precio lo dice", () => {
    expect(faltantes(c())).toEqual([]);
    expect(
      faltantes(c({ correo: "ana", autorizaDatos: false, lineas: [{ ...linea, precio: null }] }))
    ).toEqual(["un correo válido", "la autorización de datos del cliente", "el precio"]);
  });
  it("el alquiler pide canon, clics y costo por clic", () => {
    expect(faltantes(c({ tipo: "alquiler", lineas: [{ ...linea, precio: null }] }))).toEqual([
      "el canon mensual",
      "los clics incluidos",
      "el costo por clic en blanco y negro",
    ]);
  });
});

describe("totales", () => {
  it("suma IVA y pasa de 21 millones sin perderse", () => {
    expect(totalCents(c())).toBe(3_570_000_000);
  });
  it("no inventa un total para opciones ni para compra con alquiler", () => {
    const dos = [linea, { ...linea, modalidad: "alquilar" as const }];
    expect(totalCents(c({ tipo: "propuesta", lineas: [linea, linea] }))).toBeNull();
    expect(totalCents(c({ tipo: "propuesta", presentacion: "pedido", lineas: dos }))).toBeNull();
    expect(totalCents(c({ tipo: "propuesta", presentacion: "pedido", lineas: [linea, linea] }))).toBe(7_140_000_000);
  });
  it("lee pesos como se escriben en Colombia", () => {
    expect(leerPesos("$ 1.250.000")).toBe(1_250_000);
    expect(leerPesos("25,5")).toBe(25.5);
    expect(leerPesos("abc")).toBeNull();
  });
});

describe("lo que contesta la hoja", () => {
  it("solo «Enviada» es enviada", () => {
    expect(leerEstadoHoja("envio_pedido", { estadoEnvio: "Enviada", numero: "COT-0007", total: 10 })).toEqual({
      estado: "enviada",
      numero: "COT-0007",
      total: 10,
    });
    for (const t of ["", "Enviando… (x)", "En cola (CRM)", "Error: reintentando (CRM)", "otra cosa"]) {
      expect(leerEstadoHoja("envio_pedido", { estadoEnvio: t }).estado).toBe("esperar");
    }
  });
  it("una vista previa vieja no cuenta como envío", () => {
    const t = "Vista previa enviada a ventas@example.com y Telegram";
    expect(leerEstadoHoja("previa_pedida", { estadoEnvio: t }).estado).toBe("previa_lista");
    expect(leerEstadoHoja("envio_pedido", { estadoEnvio: t }).estado).toBe("esperar");
  });
  it("faltas y errores se enseñan", () => {
    expect(leerEstadoHoja("envio_pedido", { estadoEnvio: "Falta: Correo (hoy)" }).estado).toBe("error");
    expect(leerEstadoHoja("envio_pedido", { estadoEnvio: "Error: SMTP" }).estado).toBe("error");
  });
});

describe("solicitud de la web", () => {
  it("se vuelve borrador con sus equipos y sin precio inventado", () => {
    const r = desdeFormularioWeb(
      { Fecha: "2026-12-22 20:31", Servicio: "Propuesta", Nombre: "'+Ana", Teléfono: "'310 555 0000", Correo: "ANA@example.com", "Autoriza datos": "Sí" },
      [{ Equipo: "A", Modalidad: "Alquilar", Cantidad: 3 }, { Equipo: "B", Modalidad: "Comprar", Cantidad: "x" }]
    );
    expect(r.input).toMatchObject({ tipo: "propuesta", nombre: "+Ana", correo: "ana@example.com", autorizaDatos: true });
    expect(r.input.lineas).toEqual([
      { modalidad: "alquilar", equipo: "A", cantidad: 3, precio: null },
      { modalidad: "comprar", equipo: "B", cantidad: 1, precio: null },
    ]);
  });
  it("completa el código de Colombia solo a los números locales", () => {
    expect(telefonoColombia("310 555 0000")).toBe("573105550000");
    expect(telefonoColombia("+1 305 555 0000")).toBe("13055550000");
    expect(telefonoColombia("12")).toBeNull();
  });
});

it("el menú solo la enseña con el cotizador conectado", () => {
  const hay = (cotizaciones: boolean) =>
    appNavGroups({ cotizaciones, role: "owner" })[0]!.items.some((i) => i.href === "/cotizaciones");
  expect([hay(true), hay(false)]).toEqual([true, false]);
});

describe("agregar otro equipo", () => {
  it("una venta o un alquiler pasa a propuesta sin perder lo escrito", () => {
    const venta = agregarEquipo(c());
    expect(venta.tipo).toBe("propuesta");
    expect(venta.lineas).toEqual([linea, { modalidad: "comprar", equipo: "", cantidad: 1, precio: null }]);
    const conClics = { ...linea, clicsIncluidos: 1000, clicBn: 45 };
    expect(agregarEquipo(c({ tipo: "alquiler", lineas: [conClics] })).lineas[0]).toEqual({
      ...conClics,
      modalidad: "alquilar",
    });
  });
  it("una propuesta conserva la modalidad de cada equipo y respeta el tope", () => {
    const mixta = c({ tipo: "propuesta", lineas: [linea, { ...linea, modalidad: "alquilar" }] });
    expect(agregarEquipo(mixta).lineas.map((l) => l.modalidad)).toEqual(["comprar", "alquilar", "comprar"]);
    const llena = c({ tipo: "propuesta", lineas: Array.from({ length: MAX_EQUIPOS }, () => linea) });
    expect(agregarEquipo(llena).lineas).toHaveLength(MAX_EQUIPOS);
  });
});
