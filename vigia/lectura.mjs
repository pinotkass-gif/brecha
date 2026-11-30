// Vigía: lectura de las noticias con Claude (buscador web de la API de Anthropic). Dos pasos:
//   1) Claude busca qué pasó y qué espera el mercado (futuros, REM, consultoras, agenda) y toma notas con sus fuentes.
//   2) Esas notas se ordenan en un formato fijo (JSON validado) para la app y el aviso de Telegram.
// Reglas del pedido (30/11/2026): "nada de Nostradamus, sino cosas que el mercado espera que pasen". Claude no opina
// hacia dónde va el dólar: informa lo que dicen las fuentes, separa hechos de expectativas y cita de dónde sale.
import Anthropic from '@anthropic-ai/sdk';

// Sonnet y no Opus: con Opus cada lectura costaba casi USD 1 (30/11/2026). Para resumir diarios alcanza.
export const MODELO = 'claude-sonnet-5-5';
export const BUSQUEDAS = 4;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const SISTEMA = `Sos el vigía del mercado cambiario argentino de Markz. Él compra dólar oficial en el banco (con un cupo diario) y lo vende como dólar cripto/USDT en P2P, así que le importa la brecha entre el oficial y el cripto, y también el blue.

Tu trabajo: buscar en la web lo que pasó y lo que el mercado ESPERA que pase con el dólar en Argentina, y contarlo con sus fuentes. No sos adivino.

Reglas:
- Sólo lo que dicen fuentes que encontraste hoy (medios económicos serios, BCRA, INDEC, Ministerio de Economía, A3 Mercados, consultoras citadas en medios). Si algo no lo encontraste, no lo pongas.
- Separá HECHOS (lo que ya pasó, con número y fecha) de EXPECTATIVAS (lo que el mercado descuenta: precios de los futuros de dólar en A3, el REM del BCRA, proyecciones de consultoras), siempre diciendo quién lo espera.
- Nunca des tu propia predicción ni consejos de inversión. Si las fuentes no coinciden, decilo.
- Buscá también la AGENDA de las próximas 3 semanas con fecha exacta: licitaciones del Tesoro, publicación del dato de inflación (INDEC), REM del BCRA, decisiones del BCRA, vencimientos de deuda, revisiones del FMI, votaciones en el Congreso. Sólo fechas confirmadas por una fuente.
- Español rioplatense, claro y corto: él no es economista.`;

/** Formato fijo de la lectura (salidas estructuradas). */
export const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resumen', 'queMovio', 'esperaMercado', 'agenda', 'riesgos', 'sesgo', 'paraTuVuelta'],
  properties: {
    resumen: { type: 'string', description: 'Dos o tres oraciones: qué pasa hoy con el dólar y por qué.' },
    queMovio: { type: 'array', items: { type: 'string' }, description: 'Hechos de las últimas 24-72 h, con número y fuente entre paréntesis.' },
    esperaMercado: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['que', 'quien', 'fuente'], properties: { que: { type: 'string' }, quien: { type: 'string' }, fuente: { type: 'string' } } },
      description: 'Lo que el mercado descuenta (futuros, REM, consultoras), con quién lo espera y la URL.',
    },
    agenda: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['fecha', 'evento', 'porque', 'fuente'], properties: { fecha: { type: 'string', description: 'AAAA-MM-DD' }, evento: { type: 'string' }, porque: { type: 'string' }, fuente: { type: 'string' } } },
    },
    riesgos: { type: 'array', items: { type: 'string' }, description: 'Qué podría mover el dólar y conviene vigilar.' },
    sesgo: {
      type: 'object', additionalProperties: false, required: ['direccion', 'porque'],
      properties: { direccion: { type: 'string', enum: ['sube', 'baja', 'estable', 'sin_consenso'] }, porque: { type: 'string' } },
      description: 'Hacia dónde ESPERA el mercado que vaya el dólar en las próximas semanas según las fuentes (no tu opinión). sin_consenso si no coinciden o no hay datos.',
    },
    paraTuVuelta: { type: 'string', description: 'Una o dos oraciones sobre qué significa esto para comprar oficial y vender cripto (riesgos de reglas, de precio, feriados).' },
  },
};

const recortar = (x, n) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
const urlOk = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(u.trim()) ? u.trim() : null);

/** Valida y recorta lo que devolvió el paso 2 (aunque venga con el formato fijo, nunca se confía a ciegas). */
export function validarLectura(x) {
  if (!x || typeof x !== 'object') return null;
  const lista = (a, n, f) => (Array.isArray(a) ? a.slice(0, n).map(f).filter(Boolean) : []);
  const sesgo = ['sube', 'baja', 'estable', 'sin_consenso'].includes(x.sesgo?.direccion) ? x.sesgo.direccion : 'sin_consenso';
  const out = {
    resumen: recortar(x.resumen, 600),
    queMovio: lista(x.queMovio, 8, (s) => recortar(s, 400)),
    esperaMercado: lista(x.esperaMercado, 8, (e) => (recortar(e?.que, 400) ? { que: recortar(e.que, 400), quien: recortar(e.quien, 120), fuente: urlOk(e.fuente) } : null)),
    agenda: lista(x.agenda, 12, (e) => (/^\d{4}-\d{2}-\d{2}$/.test(e?.fecha ?? '') && recortar(e?.evento, 160) ? { fecha: e.fecha, evento: recortar(e.evento, 160), porque: recortar(e.porque, 300), fuente: urlOk(e.fuente) } : null)),
    riesgos: lista(x.riesgos, 6, (s) => recortar(s, 300)),
    sesgo: { direccion: sesgo, porque: recortar(x.sesgo?.porque, 400) },
    paraTuVuelta: recortar(x.paraTuVuelta, 400),
  };
  return out.resumen ? out : null;
}

/** Fuentes que usó el buscador (título y URL), sin repetir. */
export function fuentesDe(content) {
  const out = new Map();
  for (const b of content ?? []) {
    if (b?.type !== 'web_search_tool_result' || !Array.isArray(b.content)) continue; // un error del buscador viene como objeto
    for (const r of b.content) {
      const u = urlOk(r?.url);
      if (u && !out.has(u)) out.set(u, { titulo: recortar(r.title, 160) || u, url: u });
    }
  }
  return [...out.values()];
}

const textoDe = (content) => (content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');

/** Resumen corto de los datos para darle contexto a Claude (los números los pone el vigía, no Claude). */
export function contexto(informe) {
  const b = Object.fromEntries((informe.brechas ?? []).map((x) => [x.id, x.pct]));
  const d = informe.dolares ?? {};
  return [
    `Hoy es ${informe.dia} (${informe.momento === 'tarde' ? 'informe de la tarde' : 'informe de la mañana'}, hora de Buenos Aires).`,
    `Dólares (DolarAPI): oficial venta ${d.oficial?.venta ?? '—'}, blue venta ${d.blue?.venta ?? '—'}, MEP ${d.bolsa?.venta ?? '—'}, CCL ${d.contadoconliqui?.venta ?? '—'}, cripto compra ${d.cripto?.compra ?? '—'}, mayorista ${d.mayorista?.venta ?? '—'}.`,
    `Brechas contra el oficial: blue ${b.blue ?? '—'} %, MEP ${b.mep ?? '—'} %, CCL ${b.ccl ?? '—'} %, oficial→cripto ${b.vuelta ?? '—'} %.`,
    informe.riesgo ? `Riesgo país ${informe.riesgo.valor} (${informe.riesgo.fecha}; hace una semana ${informe.riesgo.semana ?? '—'}).` : '',
    informe.bcra?.banda ? `Banda cambiaria: techo ${informe.bcra.banda.techo}, mayorista ${informe.bcra.mayorista?.valor}.` : '',
    informe.bcra?.reservas ? `Reservas BCRA USD ${informe.bcra.reservas.valor} millones (${informe.bcra.reservas.fecha}), cambio en la semana ${informe.bcra.reservas.cambioSemana}.` : '',
  ].filter(Boolean).join('\n');
}

/**
 * La lectura completa. Devuelve { lectura, fuentes, uso } o tira un error con un mensaje entendible.
 * @param {object} informe de armarInforme
 * @param {{client?: Anthropic, busquedas?: number}} o
 */
export async function leerMercado(informe, { client = new Anthropic(), busquedas = BUSQUEDAS } = {}) {
  // Paso 1: buscar y tomar notas
  const messages = [{ role: 'user', content: `${contexto(informe)}\n\nBuscá las noticias de hoy y de los últimos días sobre el dólar en Argentina y lo que el mercado espera. Tomá notas ordenadas: HECHOS, QUÉ ESPERA EL MERCADO (con números, quién y URL), AGENDA (fecha exacta y URL) y RIESGOS. Poné la URL de cada dato.\n\nTenés hasta ${busquedas} búsquedas: usalas bien (por ejemplo: dólar hoy y por qué se movió; futuros A3 y REM; agenda de la semana: INDEC, licitaciones, vencimientos). Si la herramienta avisa que llegaste al límite, NO es un error: escribí las notas con todo lo que ya encontraste en las búsquedas anteriores, que eso sí vale como fuente.` }];
  let r;
  const uso = { entrada: 0, salida: 0, busquedas: 0 };
  const diag = []; // qué devolvió cada vuelta (para el registro de la corrida)
  for (let i = 0; i < 4; i++) {
    r = await client.beta.messages.create({
      model: MODELO, max_tokens: 16000, betas: [FALLBACK_BETA], fallbacks: 'default',
      output_config: { effort: 'medium' }, system: SISTEMA, messages,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: busquedas, user_location: { type: 'approximate', country: 'AR', timezone: 'America/Argentina/Buenos_Aires' } }],
    });
    uso.entrada += r.usage?.input_tokens ?? 0;
    uso.salida += r.usage?.output_tokens ?? 0;
    uso.busquedas += r.usage?.server_tool_use?.web_search_requests ?? 0;
    diag.push(`${i + 1}:${r.stop_reason} [${(r.content ?? []).map((b) => b.type + (b.content?.error_code ? `!${b.content.error_code}` : '')).join(',')}]`);
    if (r.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: r.content }); // el servidor sigue donde quedó
  }
  if (r.stop_reason === 'refusal') throw new Error('Claude no quiso hacer la lectura de hoy.');
  const notas = textoDe(r.content);
  const fuentes = fuentesDe(messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).concat(r.content));
  if (!notas.trim()) throw new Error('La búsqueda no devolvió notas.');

  // Paso 2: ordenar las notas en el formato fijo (sin buscar de nuevo)
  const s = await client.beta.messages.create({
    model: MODELO, max_tokens: 8000, betas: [FALLBACK_BETA], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA } },
    system: SISTEMA,
    messages: [{ role: 'user', content: `${contexto(informe)}\n\nOrdená estas notas en el formato pedido. Usá SÓLO lo que está en las notas (con sus URLs); si un campo no tiene datos, dejalo vacío. Fechas de la agenda en AAAA-MM-DD y desde hoy.\n\nNOTAS:\n${notas}` }],
  });
  uso.entrada += s.usage?.input_tokens ?? 0;
  uso.salida += s.usage?.output_tokens ?? 0;
  if (s.stop_reason === 'refusal') throw new Error('Claude no quiso ordenar la lectura de hoy.');
  if (s.stop_reason === 'max_tokens') throw new Error('La lectura quedó cortada.');
  let crudo;
  try { crudo = JSON.parse(textoDe(s.content)); } catch { throw new Error('La lectura no vino en el formato esperado.'); }
  const lectura = validarLectura(crudo);
  if (!lectura) throw new Error('La lectura vino vacía.');
  return { lectura: { ...lectura, modelo: s.model ?? MODELO }, fuentes: fuentes.slice(0, 15), uso, diag, notas };
}
