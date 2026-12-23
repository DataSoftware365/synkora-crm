// node construir.mjs <flujo Cotización exportado.json> <salida.json>
// Arma el flujo con el código de preparar.js y las pestañas y credenciales del flujo que ya existe.
import fs from "node:fs";
import crypto from "node:crypto";
const [, , origen, salida] = process.argv;
const w = JSON.parse(fs.readFileSync(origen, "utf8"));
const nodo = (n) => w.nodes.find((x) => x.name === n);
const C = JSON.parse(nodo("Elegir cotización").parameters.jsCode.match(/^const CLIENTE = (\{.*\});?\s*$/m)[1]);
export const pestanas = C.pestanas.map((p) => ({ nombre: p.nombre, servicios: p.servicios, calculo: p.calculo, tipo: p.tipo, modo: p.modo || "¿Cómo se presentan?" }));
const base = `https://sheets.googleapis.com/v4/spreadsheets/${C.hoja}`;
const google = nodo("Leer la hoja").credentials;
const id = (n) => { const h = crypto.createHash("sha256").update("cotizaciones-crm:" + n).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const nodes = [], connections = {};
const add = (name, type, typeVersion, x, y, parameters, extra = {}) => nodes.push({ parameters, id: id(name), name, type: `n8n-nodes-base.${type}`, typeVersion, position: [x, y], ...extra });
const une = (a, b, salidaN = 0) => { const m = ((connections[a] ??= { main: [] }).main); while (m.length <= salidaN) m.push([]); m[salidaN].push({ node: b, type: "main", index: 0 }); };
const http = (name, x, y, p) => { add(name, "httpRequest", 4.2, x, y, { ...p, authentication: "predefinedCredentialType", nodeCredentialType: "googleApi", options: { timeout: 10000 } }, { credentials: google, onError: "continueErrorOutput" }); une(name, "Responder error", 1); };
const post = (url, body) => ({ method: "POST", url, sendBody: true, specifyBody: "json", jsonBody: body });
const si = (name, x, y, campo) => add(name, "if", 2, x, y, { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose" }, conditions: [{ id: id(name + "c"), leftValue: `={{ !!$('Preparar').first().json.${campo} }}`, rightValue: true, operator: { type: "boolean", operation: "true", singleValue: true } }], combinator: "and" }, options: {} });
const rangos = [...pestanas.map((p) => `'${p.nombre}'!A1:BZ`), "'Equipos de la propuesta'!A1:Z", "'Equipos'!A1:A"].map((r) => "ranges=" + encodeURIComponent(r)).join("&");

add("Pedido del CRM", "webhook", 2, 0, 0, { httpMethod: "POST", path: "cotizaciones-crm", authentication: "headerAuth", responseMode: "responseNode", options: {} }, { webhookId: id("webhook") });
http("Leer la hoja", 220, 0, { url: `${base}/values:batchGet?${rangos}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER` });
add("Preparar", "code", 2, 440, 0, { jsCode: fs.readFileSync(new URL("./preparar.js", import.meta.url), "utf8").replace("/*PESTANAS*/[]", () => JSON.stringify(pestanas)) });
si("¿Anexa equipos?", 660, 0, "anexar");
http("Anexar equipos", 880, -120, post(`${base}/values/${encodeURIComponent("'Equipos de la propuesta'!A1")}:append?valueInputOption=USER_ENTERED`, "={{ JSON.stringify($('Preparar').first().json.anexar) }}"));
si("¿Actualiza filas?", 1100, 0, "actualizar");
http("Actualizar filas", 1320, -120, post(`${base}/values:batchUpdate`, "={{ JSON.stringify($('Preparar').first().json.actualizar) }}"));
si("¿Fila nueva?", 1540, 0, "nueva");
http("Agregar la cotización", 1760, -120, post(`={{ '${base}/values/' + encodeURIComponent($('Preparar').first().json.nueva.rango) + ':append?valueInputOption=USER_ENTERED' }}`, "={{ JSON.stringify($('Preparar').first().json.nueva.cuerpo) }}"));
add("Responder al CRM", "respondToWebhook", 1.1, 1980, 0, { respondWith: "json", responseBody: "={{ JSON.stringify($('Preparar').first().json.respuesta) }}", options: {} });
add("Responder error", "respondToWebhook", 1.1, 1980, 260, { respondWith: "json", responseBody: '={{ JSON.stringify({ ok: false, error: "Google no respondió" }) }}', options: { responseCode: 502 } });
une("Pedido del CRM", "Leer la hoja"); une("Leer la hoja", "Preparar"); une("Preparar", "¿Anexa equipos?");
for (const [s, h, sig] of [["¿Anexa equipos?", "Anexar equipos", "¿Actualiza filas?"], ["¿Actualiza filas?", "Actualizar filas", "¿Fila nueva?"], ["¿Fila nueva?", "Agregar la cotización", "Responder al CRM"]]) { une(s, h, 0); une(s, sig, 1); une(h, sig, 0); }
fs.writeFileSync(salida, JSON.stringify({ name: "LeadFlow · Cotizaciones del CRM", nodes, connections, active: false, settings: { executionOrder: "v1", timezone: C.zona }, pinData: {} }, null, 2));
console.log("flujo:", nodes.length, "pasos");

// El paso que se agrega al flujo «Contactos»: cada solicitud de la web también llega al CRM.
const [, , , , salidaPaso, crmUrl] = process.argv;
if (salidaPaso && crmUrl) {
  const paso = {
    parameters: { method: "POST", url: `${crmUrl}/api/cotizaciones/entrada`, authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth", sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify({ fila: $('Armar contacto').first().json.fila, lineas: $('Armar contacto').first().json.lineas }) }}", options: { timeout: 10000 } },
    id: id("entrada"), name: "Avisar al CRM", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [912, 112],
    // Si el CRM no contesta, la hoja, el correo y Telegram siguen igual.
    onError: "continueRegularOutput", retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
  };
  fs.writeFileSync(salidaPaso, JSON.stringify({ nodes: [paso], connections: {} }, null, 2));
}
