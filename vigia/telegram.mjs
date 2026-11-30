// Vigía: el aviso al celular por Telegram (texto simple, sin formato, para que ningún carácter lo rompa).

export const SITIO = 'https://pinotkass-gif.github.io/brecha/#vigia';
const NIVEL = { rojo: '🔴', amarillo: '🟡', verde: '🟢' };
const PRESION = { alta: 'ALTA', media: 'media', baja: 'baja', sin_datos: 'sin datos' };
const SESGO = { sube: 'el mercado espera que SUBA', baja: 'el mercado espera que BAJE', estable: 'el mercado espera que siga ESTABLE', sin_consenso: 'no hay consenso' };
const n = (x, d = 2) => (x === null || x === undefined ? '—' : Number(x).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const signo = (x) => (x > 0 ? `+${n(x)}` : n(x));
const fecha = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** El mensaje del vigía (≤ 4.000 caracteres: el máximo de Telegram es 4.096). */
export function mensaje(inf) {
  const d = inf.dolares ?? {};
  const l = [];
  l.push(`👁 Vigía cambiario · ${inf.momento === 'tarde' ? 'cierre' : 'mañana'} ${fecha(inf.dia)}`);
  l.push('');
  l.push(`Presión sobre el dólar: ${PRESION[inf.presion?.nivel] ?? '—'} (${inf.presion?.puntos ?? 0}/${inf.presion?.max ?? 0})`);
  if (d.oficial) l.push(`Oficial $ ${n(d.oficial.venta, 0)} · Blue $ ${n(d.blue?.venta, 0)} · MEP $ ${n(d.bolsa?.venta, 0)} · CCL $ ${n(d.contadoconliqui?.venta, 0)}`);
  for (const b of inf.brechas ?? []) {
    if (b.id === 'mep') continue;
    l.push(`• ${b.nombre}: ${signo(b.pct)} %${b.pctSemana !== null ? ` (hace 1 semana ${signo(b.pctSemana)} %)` : ''}`);
  }
  if (inf.vuelta) l.push(`• Mejor P2P: ${inf.vuelta.donde} $ ${n(inf.vuelta.mejorVenta)} (${signo(inf.vuelta.pctBruto)} % sobre el oficial, antes del % de los USDT)`);
  l.push('');
  for (const s of inf.semaforos ?? []) l.push(`${NIVEL[s.nivel] ?? '⚪'} ${s.titulo}: ${s.texto}`);
  const lec = inf.lectura;
  if (lec && inf.lecturaDe && inf.lecturaDe !== inf.generado) {
    l.push('');
    l.push(`📰 Noticias: las de la mañana (se leen una vez por día). Sesgo según las fuentes: ${SESGO[lec.sesgo?.direccion] ?? 'no hay consenso'}.`);
  } else if (lec) {
    l.push('');
    l.push(`📰 ${lec.resumen}`);
    if (lec.esperaMercado?.length) {
      l.push('');
      l.push('Qué espera el mercado:');
      for (const e of lec.esperaMercado.slice(0, 4)) l.push(`• ${e.que}${e.quien ? ` (${e.quien})` : ''}`);
    }
    l.push(`Sesgo según las fuentes: ${SESGO[lec.sesgo?.direccion] ?? 'no hay consenso'}.`);
    if (lec.paraTuVuelta) l.push(`Para tu vuelta: ${lec.paraTuVuelta}`);
  } else if (inf.lecturaError) {
    l.push('');
    l.push(`(Sin lectura de noticias: ${inf.lecturaError})`);
  }
  const prox = (inf.agenda ?? []).slice(0, 5);
  if (prox.length) {
    l.push('');
    l.push('Agenda:');
    for (const a of prox) l.push(`• ${fecha(a.fecha)} ${a.evento}`);
  }
  if (inf.errores?.length) { l.push(''); l.push(`Faltaron datos: ${inf.errores.join('; ')}`); }
  l.push('');
  l.push(`Todo el detalle: ${SITIO}`);
  l.push('Sólo información: no es un consejo de inversión.');
  let t = l.join('\n');
  if (t.length > 4000) t = `${t.slice(0, 3950)}…\n\n${SITIO}`;
  return t;
}

/** Manda el mensaje. Devuelve {ok} o {ok:false, error} (nunca muestra el token). */
export async function enviar(texto, { token, chatId, fetch: f = globalThis.fetch }) {
  if (!token || !chatId) return { ok: false, error: 'faltan los datos del bot de Telegram' };
  try {
    const r = await f(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: texto, link_preview_options: { is_disabled: true } }),
    });
    const j = await r.json().catch(() => ({}));
    return j.ok ? { ok: true } : { ok: false, error: `Telegram respondió ${r.status}${j.description ? `: ${String(j.description).slice(0, 120)}` : ''}` };
  } catch (e) {
    return { ok: false, error: `no pude conectar con Telegram (${e?.message ?? 'error'})` };
  }
}

