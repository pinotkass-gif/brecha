// Vigía: agenda de los próximos días. Fechas fijas que se saben de antemano (feriados, pago de bonos, aguinaldo) más
// los eventos que encuentre la lectura de noticias (con su fuente). Puro.

/** Fechas fijas de todos los años (día-mes) que mueven el mercado de cambios. */
export const FIJAS = [
  { md: '01-09', evento: 'Pago de bonos Bonares y Globales (capital e intereses)', porque: 'El Tesoro necesita dólares para pagar: se mira si los tiene sin tocar reservas y qué hacen los bonistas con lo que cobran.' },
  { md: '07-09', evento: 'Pago de bonos Bonares y Globales (capital e intereses)', porque: 'El Tesoro necesita dólares para pagar: se mira si los tiene sin tocar reservas y qué hacen los bonistas con lo que cobran.' },
  { md: '06-30', evento: 'Vence el medio aguinaldo (primera cuota)', porque: 'Entran pesos extra al bolsillo de la gente: históricamente sube la demanda de dólares.' },
  { md: '12-18', evento: 'Vence el medio aguinaldo (segunda cuota)', porque: 'Entran pesos extra al bolsillo de la gente: históricamente sube la demanda de dólares, sobre todo con las vacaciones.' },
];

const diaMas = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (x, n) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
const urlOk = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(u) ? u : null);

/**
 * Eventos de los próximos `dias` días.
 * @param {string} hoy AAAA-MM-DD
 * @param {{feriados?: Array, encontrados?: Array}} o feriados de ArgentinaDatos; encontrados por la lectura de noticias
 */
export function armarAgenda(hoy, { feriados = [], encontrados = [], dias = 21 } = {}) {
  const hasta = diaMas(hoy, dias);
  const out = [];
  for (let d = hoy; d <= hasta; d = diaMas(d, 1)) {
    for (const f of FIJAS) if (d.slice(5) === f.md) out.push({ fecha: d, evento: f.evento, porque: f.porque, tipo: 'fija', fuente: null });
  }
  for (const f of Array.isArray(feriados) ? feriados : []) {
    if (!f || !FECHA.test(f.fecha) || f.fecha < hoy || f.fecha > hasta) continue;
    out.push({ fecha: f.fecha, evento: `Feriado: ${texto(f.nombre, 80)}`, porque: 'Los bancos no abren: no se puede comprar dólar oficial ese día (el cripto y el P2P sí operan).', tipo: 'feriado', fuente: null });
  }
  for (const e of Array.isArray(encontrados) ? encontrados : []) {
    if (!e || !FECHA.test(e.fecha) || e.fecha < hoy || e.fecha > hasta || !texto(e.evento, 160)) continue;
    // si ya hay un evento igual ese día (por ejemplo el mismo feriado), no se repite
    if (/feriado|no laborable/i.test(e.evento) && out.some((x) => x.fecha === e.fecha && x.tipo === 'feriado')) continue;
    if (out.some((x) => x.fecha === e.fecha && x.evento.toLowerCase() === texto(e.evento, 160).toLowerCase())) continue;
    out.push({ fecha: e.fecha, evento: texto(e.evento, 160), porque: texto(e.porque, 300), tipo: 'noticias', fuente: urlOk(e.fuente) });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}
