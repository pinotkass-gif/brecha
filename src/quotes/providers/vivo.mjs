// Cotizaciones al minuto (3.19). DolarAPI copia a DolarHoy y a Ámbito UNA VEZ POR HORA (a los :06, de 9 a 18 h),
// así que su dato puede tener hasta una hora de atraso; en un día en que el dólar sube, se ve más bajo que en
// DolarHoy. Para achicar ese atraso, junto con DolarAPI se consultan:
//   - CriptoYa GET /api/dolar (CORS abierto, se renueva cada minuto): oficial (= Banco Nación, mismo dato que su
//     /api/bancostodos), con su hora. Su blue es el de Ámbito, otro relevamiento: el 09/12 a las 13:23 DolarHoy
//     bajó a 1.650 / 1.670 y Ámbito/CriptoYa siguieron en 1.655 / 1.675. Como la referencia del propietario es
//     DolarHoy, el blue sigue de DolarAPI (= DolarHoy, hasta 1 h de atraso). Para usar el de Ámbito al minuto,
//     sumar 'blue' a MERCADOS_VIVO.
//   - data912 GET /live/arg_bonds (CORS abierto, se renueva cada 20 s; proyecto personal gratuito que avisa que
//     se puede dar de baja, límite 120 consultas/min): MEP y CCL calculados con las puntas del AL30, como hace
//     DolarHoy. MEP compra = AL30 compra / AL30D venta; MEP venta = AL30 venta / AL30D compra (CCL igual con AL30C).
//     La API no informa la hora del dato: se usa sólo con el mercado abierto (11 a 17 h hábiles); fuera de horario
//     queda el de DolarAPI, que guardó el cierre de DolarHoy.
// Cripto sigue de DolarAPI (es el USDC de DolarHoy; las puntas de CriptoYa a veces vienen cruzadas).
// Un dato al minuto reemplaza al de DolarAPI sólo si es válido, más nuevo y no se aleja más de UMBRAL_VIVO_PCT
// (un dato roto no pisa a uno bueno). Si CriptoYa o data912 fallan, queda DolarAPI y nada más cambia.
import { proveedorDolarAPI } from './dolarapi.mjs';
import { esValido, UMBRAL_SPREAD_PCT, PRECIO_MINIMO, PRECIO_MAXIMO, TOLERANCIA_FUTURO_MS } from '../calidad.mjs';
import { mercadoAbierto, HORARIOS_DEFECTO } from '../calendario.mjs';

export const URL_CRIPTOYA_DOLAR = 'https://criptoya.com/api/dolar';
export const URL_BONOS = 'https://data912.com/live/arg_bonds';
/** Más que esto de diferencia con DolarAPI = dato sospechoso: se queda el de DolarAPI. */
export const UMBRAL_VIVO_PCT = 8;
export const FUENTE_CRIPTOYA = 'CriptoYa';
export const FUENTE_BONOS = 'Bonos AL30 (data912)';
/** Mercados que se toman al minuto (el resto, de DolarAPI). */
export const MERCADOS_VIVO = ['oficial', 'mep', 'ccl'];

const ausente = (x) => x === null || x === undefined;
const precio = (x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);

/** Arma una cotización con los mismos controles que la de DolarAPI. Precios como texto exacto (2 decimales como mucho). */
export function armarCotizacion({ compra, venta, fechaFuente, fetchedAt, fuente, fuenteOriginal = null }) {
  const problemas = [];
  let c = precio(compra);
  let v = precio(venta);
  if (ausente(compra)) problemas.push('compra_ausente');
  else if (c === null) problemas.push('compra_invalida');
  if (ausente(venta)) problemas.push('venta_ausente');
  else if (v === null) problemas.push('venta_invalida');
  const fuera = (x) => x !== null && (x < PRECIO_MINIMO || x > PRECIO_MAXIMO);
  if (fuera(c) || fuera(v)) {
    problemas.push('precio_fuera_de_rango');
    if (fuera(c)) c = null;
    if (fuera(v)) v = null;
  }
  if (c !== null && v !== null) {
    if (v < c) problemas.push('puntas_invertidas');
    else if ((v / c - 1) * 100 > UMBRAL_SPREAD_PCT) problemas.push('spread_inusual');
  }
  let fecha = null;
  const t = typeof fechaFuente === 'number' ? fechaFuente : Date.parse(fechaFuente ?? '');
  if (Number.isFinite(t)) {
    fecha = new Date(t).toISOString();
    if (t - Date.parse(fetchedAt) > TOLERANCIA_FUTURO_MS) problemas.push('fecha_futura');
  } else problemas.push('fecha_invalida');
  const txt = (x) => (x === null ? null : String(Math.round(x * 100) / 100));
  return { compra: txt(c), venta: txt(v), fechaFuente: fecha, fuente, fuenteOriginal, valido: esValido(problemas), problemas };
}

/** CriptoYa /api/dolar → { oficial, blue } (bid = compra, ask = venta; timestamp en segundos). El blue es el de Ámbito. */
export function interpretarCriptoYaDolar(data, fetchedAt) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  const tomar = (o, fuenteOriginal) => (o && typeof o === 'object' && Number.isFinite(o.timestamp)
    ? armarCotizacion({ compra: o.bid, venta: o.ask, fechaFuente: o.timestamp * 1000, fetchedAt, fuente: FUENTE_CRIPTOYA, fuenteOriginal })
    : null);
  const oficial = tomar(data.oficial, 'Banco Nación');
  const blue = tomar(data.blue, 'Ámbito Financiero');
  if (oficial) out.oficial = oficial;
  if (blue) out.blue = blue;
  return out;
}

/**
 * data912 /live/arg_bonds → { mep, ccl } con las puntas del AL30. Sólo con el mercado abierto (no informa la hora).
 * @param {Array} filas
 * @param {string} fetchedAt ISO
 * @param {{cal?: object, horario?: object}} [opts]
 */
export function mepCclDeBonos(filas, fetchedAt, { cal = {}, horario = HORARIOS_DEFECTO.mep } = {}) {
  const out = {};
  if (!Array.isArray(filas)) return out;
  if (!mercadoAbierto(Date.parse(fetchedAt), horario, cal)) return out;
  const b = Object.fromEntries(filas.filter((x) => x && typeof x.symbol === 'string').map((x) => [x.symbol, x]));
  const pesos = b.AL30;
  const par = (sim) => {
    const d = b[sim];
    if (!pesos || !d) return null;
    const pb = precio(pesos.px_bid), pa = precio(pesos.px_ask), db = precio(d.px_bid), da = precio(d.px_ask);
    if (!pb || !pa || !db || !da) return null; // sin puntas (subasta, pre-apertura): queda DolarAPI
    return armarCotizacion({ compra: pb / da, venta: pa / db, fechaFuente: fetchedAt, fetchedAt, fuente: FUENTE_BONOS, fuenteOriginal: `AL30 en pesos y ${sim} (BYMA)` });
  };
  const mep = par('AL30D');
  const ccl = par('AL30C');
  if (mep) out.mep = mep;
  if (ccl) out.ccl = ccl;
  return out;
}

async function pedirJSON(fetchImpl, url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`respondió ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta CriptoYa y data912 en paralelo. Nunca falla: lo que no llega queda en `errores`.
 * @returns {Promise<{cotizaciones: Record<string, object>, errores: string[]}>}
 */
export async function obtenerVivo({ fetchImpl = globalThis.fetch, timeoutMs = 6000, ahora = () => new Date(), cal = {}, mercados = MERCADOS_VIVO } = {}) {
  const fetchedAt = ahora().toISOString();
  const errores = [];
  const bonosAbiertos = mercadoAbierto(Date.parse(fetchedAt), HORARIOS_DEFECTO.mep, cal);
  const [cy, bonos] = await Promise.all([
    pedirJSON(fetchImpl, URL_CRIPTOYA_DOLAR, timeoutMs).catch((e) => { errores.push(`CriptoYa: ${e?.name === 'AbortError' ? 'no respondió' : e?.message || 'sin conexión'}`); return null; }),
    // Fuera de horario no se consulta data912: su dato no se usaría.
    bonosAbiertos
      ? pedirJSON(fetchImpl, URL_BONOS, timeoutMs).catch((e) => { errores.push(`data912: ${e?.name === 'AbortError' ? 'no respondió' : e?.message || 'sin conexión'}`); return null; })
      : null,
  ]);
  let cotizaciones = {};
  try {
    const todas = { ...interpretarCriptoYaDolar(cy, fetchedAt), ...mepCclDeBonos(bonos, fetchedAt, { cal }) };
    cotizaciones = Object.fromEntries(Object.entries(todas).filter(([id]) => mercados.includes(id)));
  } catch {
    errores.push('formato inesperado');
  }
  return { cotizaciones, errores };
}

/**
 * Junta la respuesta de DolarAPI con los datos al minuto. Por mercado, el dato al minuto reemplaza al de DolarAPI
 * si es válido, más nuevo y está a menos de `umbralPct` (o si el de DolarAPI falta o no sirve).
 * Si DolarAPI falló, se devuelve su respuesta tal cual (con sus reglas de espera y reintento).
 */
export function combinar(base, vivo, { umbralPct = UMBRAL_VIVO_PCT } = {}) {
  if (!base?.ok) return base;
  const cotizaciones = { ...base.cotizaciones };
  const faltantes = [...(base.faltantes ?? [])];
  const refrescados = [];
  for (const [id, q] of Object.entries(vivo?.cotizaciones ?? {})) {
    if (!q?.valido || !q.venta) continue;
    const a = cotizaciones[id];
    if (!a || !a.valido || !a.venta) {
      cotizaciones[id] = q;
      refrescados.push(id);
      const i = faltantes.indexOf(id);
      if (i >= 0) faltantes.splice(i, 1);
      continue;
    }
    const tq = Date.parse(q.fechaFuente ?? ''), ta = Date.parse(a.fechaFuente ?? '');
    if (!Number.isFinite(tq) || (Number.isFinite(ta) && tq <= ta)) continue;
    if (Math.abs(Number(q.venta) / Number(a.venta) - 1) * 100 > umbralPct) continue;
    cotizaciones[id] = q;
    refrescados.push(id);
  }
  return { ...base, cotizaciones, faltantes, refrescados };
}

/** DolarAPI + oficial, MEP y CCL al minuto. Mismo id y nombre que DolarAPI: la consulta, la espera y los textos no cambian. */
export const proveedorConVivo = {
  ...proveedorDolarAPI,
  fuentesOriginales: { ...proveedorDolarAPI.fuentesOriginales, oficial: 'Banco Nación (CriptoYa) o Ámbito Financiero', mep: 'AL30 (data912) o DolarHoy', ccl: 'AL30 (data912) o DolarHoy' },
  obtener: async (opts = {}) => {
    const [base, vivo] = await Promise.all([
      proveedorDolarAPI.obtener(opts),
      obtenerVivo({ fetchImpl: opts.fetchImpl, ahora: opts.ahora, timeoutMs: Math.min(opts.timeoutMs ?? 6000, 6000) }).catch(() => null),
    ]);
    return combinar(base, vivo);
  },
};
