// Nodo «Preparar» del flujo «Cotizaciones del CRM» (n8n, «Run Once for All Items»).
// Recibe el pedido del CRM y la hoja ya leída; decide qué escribir. No envía nada: al poner
// «Vista previa» o «Enviar», el flujo «Cotización» de siempre arma el PDF y manda el correo.
// La cotización se reconoce por su id en «Notas»: repetir un pedido no duplica la fila.
const PESTANAS = /*PESTANAS*/[];
const LINEAS = 'Equipos de la propuesta';

const p = $('Pedido del CRM').first().json.body || {};
const rangos = $input.first().json.valueRanges || [];
const tablas = PESTANAS.map((t, k) => { const f = rangos[k]?.values || []; return { ...t, enc: (f[0] || []).map(String), filas: f.slice(1) }; });
const eq = rangos[PESTANAS.length]?.values || [];
const EQ = { nombre: LINEAS, calculo: ['Subtotal', 'IVA', 'Total'], enc: (eq[0] || []).map(String), filas: eq.slice(1) };
const catalogo = (rangos[PESTANAS.length + 1]?.values || []).slice(1).map((f) => String(f[0] ?? '').trim()).filter(Boolean);

const fin = (respuesta) => [{ json: { respuesta, anexar: null, actualizar: null, nueva: null } }];
const v = (t, f, c) => { const x = t.enc.indexOf(c); return x < 0 ? '' : f[x] ?? ''; };
const letra = (k) => { let s = ''; for (k += 1; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s; return s; };
const q = (n) => `'${n.replace(/'/g, "''")}'`;
// Un texto que empieza con = + - @ se tomaría como fórmula.
const seguro = (x) => (typeof x === 'string' && /^[=+\-@]/.test(x) ? `'${x}` : x ?? '');
const limpio = (x) => String(x ?? '').trim().toLowerCase();
const cifras = (x) => String(x ?? '').replace(/\D/g, '').slice(-10);
const igual = (a, b) => !!a && a === b;
// La hoja entrega las fechas como número de serie: así no importa con qué formato se vean.
const cuando = (x) => { if (typeof x === 'number') x = new Date(Math.round((x - 25569) * 1440) * 60000).toISOString().replace('T', ' '); const m = String(x ?? '').match(/(\d{4})-(\d{1,2})-(\d{1,2})\D+(\d{1,2}):(\d{2})/); return m ? m.slice(1).map(Number).join('-') : ''; };
const idOk = (x) => /^cot_[a-z0-9]{10,40}$/.test(String(x));

const buscar = (id) => {
  for (const t of tablas) for (let r = 0; r < t.filas.length; r++) if (String(v(t, t.filas[r], 'Notas')).includes(`CRM:${id}`)) return { t, r, f: t.filas[r] };
  return null;
};

if (p.accion === 'equipos') return fin({ ok: true, equipos: [...new Set(catalogo)] });

if (p.accion === 'estado') {
  const cotizaciones = {};
  for (const id of (Array.isArray(p.ids) ? p.ids : []).filter(idOk).slice(0, 50)) {
    const e = buscar(id);
    if (!e) continue;
    const total = e.t.calculo[2] ? v(e.t, e.f, e.t.calculo[2]) : '';
    cotizaciones[id] = { numero: String(v(e.t, e.f, 'N.º de cotización')) || null, estadoEnvio: String(v(e.t, e.f, 'Estado de envío')) || null, total: typeof total === 'number' ? total : null };
  }
  return fin({ ok: true, cotizaciones });
}

if (p.accion !== 'guardar') return fin({ ok: false, error: 'Acción desconocida' });
const d = p.datos || {};
const destino = tablas.find((t) => t.servicios.includes(p.servicio));
if (!idOk(p.id) || !destino || !cuando(p.fecha) || !Array.isArray(d.lineas) || !d.lineas.length) return fin({ ok: false, error: 'El pedido del CRM llegó incompleto' });
const faltanColumnas = ['Notas', 'Enviar cotización', 'Estado de envío', 'N.º de cotización', 'Servicio'].filter((c) => !destino.enc.includes(c));
if (faltanColumnas.length) return fin({ ok: false, error: `A la hoja le falta la columna ${faltanColumnas.join(', ')} en «${destino.nombre}»` });

let e = buscar(p.id);
if (!e) {
  // Una solicitud de la web ya tiene su fila: mismo minuto y mismo correo, teléfono o nombre
  // (el asesor pudo corregir alguno). Se usa si es una sola y está sin cotizar.
  const c = [];
  for (const t of tablas) t.filas.forEach((f, r) => {
    if (!v(t, f, 'N.º de cotización') && !/CRM:cot_/.test(String(v(t, f, 'Notas'))) && cuando(v(t, f, 'Fecha')) === cuando(p.fecha)
      && (igual(limpio(v(t, f, 'Correo')), limpio(d.correo)) || igual(cifras(v(t, f, 'Teléfono')), cifras(d.telefono)) || igual(limpio(v(t, f, 'Nombre')), limpio(d.nombre)))) c.push({ t, r, f });
  });
  if (c.length === 1) e = c[0];
}
const celda = (t, r, col) => `${q(t.nombre)}!${letra(t.enc.indexOf(col))}${r + 2}`;
const data = [];
const poner = (t, r, valores) => { for (const [c, x] of Object.entries(valores)) if (t.enc.includes(c) && !t.calculo.includes(c)) data.push({ range: celda(t, r, c), values: [[seguro(x)]] }); };
const notas = (antes) => { const marca = `CRM:${p.id}`; const base = String(antes ?? '').replace(/\s*\[Nota del CRM\][\s\S]*?(?=\s*CRM:cot_|$)/, '').replace(marca, '').trim(); return [base, d.notas ? `[Nota del CRM] ${d.notas}` : '', marca].filter(Boolean).join('\n'); };

if (e) {
  const estado = String(v(e.t, e.f, 'Estado de envío'));
  // Ya salió o está saliendo: no se toca nada, el CRM solo espera el resultado.
  if (/^(enviada|enviando)/i.test(estado)) return fin({ ok: true, ya: true });
  if (e.t !== destino) {
    // Cambió de servicio: el flujo «Cotización» mueve la fila en su próxima vuelta y el CRM repite.
    poner(e.t, e.r, { Servicio: p.servicio, 'Enviar cotización': '', Notas: notas(v(e.t, e.f, 'Notas')) });
    return [{ json: { respuesta: { ok: true, repetir: true }, anexar: null, actualizar: { valueInputOption: 'USER_ENTERED', data }, nueva: null } }];
  }
}

const numero = e ? String(v(e.t, e.f, 'N.º de cotización')) : '';
const uno = d.lineas[0];
const clics = (l) => ({ '¿Incluye clics?': l.clicsIncluidos ? 'Sí' : 'No', 'Clics incluidos': l.clicsIncluidos ?? '', 'Costo clic B/N': l.clicBn ?? '', 'Costo clic color': l.clicColor ?? '', 'Costo escaneo': l.escaneo ?? '' });
const comunes = {
  Servicio: p.servicio, Nombre: d.nombre, Empresa: d.empresa, 'Teléfono': d.telefono ? `'${d.telefono}` : '', Correo: d.correo, Municipio: d.municipio,
  'Autoriza datos': d.autorizaDatos ? 'Sí' : 'No', 'Párrafo para la cotización': d.parrafo, Notas: notas(e ? v(e.t, e.f, 'Notas') : ''),
  'Enviar cotización': p.modo === 'enviar' ? 'Enviar' : 'Vista previa',
  // Con número, el flujo «Cotización» solo reintenta si el estado empieza por «Error».
  'Estado de envío': numero ? 'Error: reintentando (CRM)' : 'En cola (CRM)',
};
const propios = destino.tipo === 'propuesta' ? { [destino.modo]: d.presentacion === 'pedido' ? 'Pedido: se suman' : 'Opciones: el cliente elige una' }
  : destino.nombre === 'Alquiler' ? { Equipo: uno.equipo, Cantidad: uno.cantidad, 'Cargo fijo mensual': uno.precio, ...clics(uno), 'Plazo (meses)': d.plazoMeses ?? '' }
    : { Equipo: uno.equipo, Cantidad: uno.cantidad, 'Precio unitario': uno.precio };

let anexar = null;
if (destino.tipo === 'propuesta') {
  const [, mes, dia, h, m] = String(p.fecha).match(/\d{4}-(\d\d)-(\d\d) (\d\d):(\d\d)/) || [];
  // La misma cuenta que hace la columna «Referencia».
  const ref = (e && String(v(e.t, e.f, 'Referencia')).trim()) || `${String(d.nombre).trim()} · ${dia}/${mes} ${h}:${m}`;
  const fila = (l, k) => ({ Cliente: ref, 'Línea': k + 1, Modalidad: l.modalidad === 'alquilar' ? 'Alquilar' : 'Comprar', Equipo: l.equipo, Cantidad: l.cantidad, 'Precio o canon (sin IVA)': l.precio, ...(l.modalidad === 'alquilar' ? clics(l) : { '¿Incluye clics?': '', 'Clics incluidos': '', 'Costo clic B/N': '', 'Costo clic color': '', 'Costo escaneo': '' }) });
  const mias = EQ.filas.map((f, r) => [f, r]).filter(([f]) => String(v(EQ, f, 'Cliente')).trim() === ref).map(([, r]) => r);
  // Sin fila propia pero con equipos de esa referencia: un intento a medias, o alguien con el mismo nombre y minuto.
  if (!e && mias.length > d.lineas.length) return fin({ ok: false, error: `Ya hay otra propuesta con la referencia «${ref}» en la hoja` });
  const lineas = d.lineas.map(fila);
  mias.forEach((r, k) => poner(EQ, r, lineas[k] || Object.fromEntries(Object.keys(lineas[0]).map((c) => [c, '']))));
  const nuevas = lineas.slice(mias.length);
  if (nuevas.length) anexar = { values: nuevas.map((l) => EQ.enc.map((c) => (EQ.calculo.includes(c) ? null : seguro(l[c])))) };
}

let nueva = null;
if (e) poner(e.t, e.r, { ...propios, ...comunes });
else {
  const todo = { Fecha: p.fecha, Tipo: 'CRM', Estado: 'Nuevo', ...propios, ...comunes };
  nueva = { rango: `${q(destino.nombre)}!A1`, cuerpo: { values: [destino.enc.map((c) => (destino.calculo.includes(c) ? null : seguro(todo[c])))] } };
}
return [{ json: { respuesta: { ok: true }, anexar, actualizar: data.length ? { valueInputOption: 'USER_ENTERED', data } : null, nueva } }];
