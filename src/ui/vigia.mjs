// Pestaña «Vigía» (30/11/2026): muestra el informe que arma la tarea automática a las 9:30 y a las 16:30
// (vigia/correr.mjs en GitHub) y deja publicado junto a la app en vigia/datos/ultimo.json. Acá sólo se lee y se muestra:
// todo el texto viene escapado y los links sólo pueden ser https.
import { esc } from './comun.mjs';

const NIVEL = { rojo: 'Presión', amarillo: 'Atención', verde: 'Tranquilo' };
const PRESION = { alta: 'Alta', media: 'Media', baja: 'Baja', sin_datos: 'Sin datos' };
const SESGO = { sube: 'Que suba', baja: 'Que baje', estable: 'Que siga estable', sin_consenso: 'No hay consenso' };
const CUANDO = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const n = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? '—' : Number(x).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const signo = (x) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : ''}${n(x)} %`);
const fecha = (dia) => (typeof dia === 'string' && dia.length >= 10 ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : '');
const link = (url, texto) => (typeof url === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(url) ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(texto)}</a>` : esc(texto));
const lista = (xs) => (Array.isArray(xs) ? xs : []);

/** El informe (ya bajado) → HTML. Exportado para probarlo sin red. */
export function htmlVigia(inf, { ahora = new Date(), historial = [] } = {}) {
  if (!inf || typeof inf !== 'object' || !inf.generado) {
    return '<p class="hint">Todavía no hay un informe del vigía. Se arma solo a las 9:30 y a las 16:30 (días hábiles y fines de semana) y queda acá.</p>';
  }
  const horas = (ahora.getTime() - Date.parse(inf.generado)) / 3600000;
  const viejo = horas > 30 ? `<div class="banner" role="status"><p><strong>Este informe es de hace ${Math.floor(horas / 24)} ${Math.floor(horas / 24) === 1 ? 'día' : 'días'}.</strong> La tarea automática no corrió: revisá en GitHub (Actions) o esperá al próximo horario.</p></div>` : '';
  const p = inf.presion ?? {};
  const d = inf.dolares ?? {};
  const v = inf.vuelta;
  const sem = lista(inf.semaforos).map((s) => `<li class="vig-sem ${esc(s.nivel)}" data-testid="vig-sem-${esc(s.id)}">
      <span class="vig-punto" aria-hidden="true"></span>
      <div><p><strong>${esc(s.titulo)}</strong> · <span class="vig-nivel">${esc(NIVEL[s.nivel] ?? s.nivel)}</span></p><p>${esc(s.texto)}</p><p class="hint">${esc(s.regla ?? '')}</p></div>
    </li>`).join('');
  const brechas = lista(inf.brechas).map((b) => `<tr><th scope="row">${esc(b.nombre)}<br><span class="unit">$ ${n(b.precio)}</span></th><td>${signo(b.pct)}</td><td>${signo(b.pctSemana)}</td><td class="${b.cambio > 0 ? 'neg' : b.cambio < 0 ? 'pos' : ''}">${b.cambio === null ? '—' : `${b.cambio > 0 ? '+' : ''}${n(b.cambio)} pts`}</td></tr>`).join('');
  const l = inf.lectura;
  const lectura = l ? `<section class="vig-bloque" data-testid="vig-lectura">
      <h3>Qué pasa y qué espera el mercado</h3>
      ${inf.lecturaDe && inf.lecturaDe !== inf.generado ? `<p class="hint" data-testid="vig-lectura-de">Noticias leídas a la mañana (${esc(CUANDO.format(new Date(inf.lecturaDe)))}): se leen una vez por día. Los dólares y los semáforos sí son de ahora.</p>` : ''}
      <p>${esc(l.resumen)}</p>
      ${lista(l.queMovio).length ? `<p class="vig-sub">Lo que pasó</p><ul>${lista(l.queMovio).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${lista(l.esperaMercado).length ? `<p class="vig-sub">Lo que espera el mercado</p><ul data-testid="vig-espera">${lista(l.esperaMercado).map((e) => `<li>${esc(e.que)}${e.quien ? ` <span class="unit">(${esc(e.quien)})</span>` : ''}${e.fuente ? ` · ${link(e.fuente, 'fuente')}` : ''}</li>`).join('')}</ul>` : ''}
      <p data-testid="vig-sesgo"><strong>Según las fuentes:</strong> ${esc(SESGO[l.sesgo?.direccion] ?? 'No hay consenso')}${l.sesgo?.porque ? `. ${esc(l.sesgo.porque)}` : ''}</p>
      ${lista(l.riesgos).length ? `<p class="vig-sub">Para vigilar</p><ul>${lista(l.riesgos).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${l.paraTuVuelta ? `<p><strong>Para tu vuelta:</strong> ${esc(l.paraTuVuelta)}</p>` : ''}
      ${lista(inf.fuentes).length ? `<details class="vig-fuentes"><summary>Fuentes que leyó (${lista(inf.fuentes).length})</summary><ul>${lista(inf.fuentes).map((f) => `<li>${link(f.url, f.titulo || f.url)}</li>`).join('')}</ul></details>` : ''}
      <p class="hint">Lo lee Claude con el buscador web: resume lo que dicen las fuentes, no predice. Revisá las fuentes antes de decidir.</p>
    </section>`
    : `<p class="hint" data-testid="vig-sin-lectura">Sin lectura de noticias en este informe${inf.lecturaError ? `: ${esc(inf.lecturaError)}` : ''}.</p>`;
  const agenda = lista(inf.agenda).length ? `<section class="vig-bloque"><h3>Agenda</h3><ul class="vig-agenda" data-testid="vig-agenda">${lista(inf.agenda).map((a) => `<li><strong>${esc(fecha(a.fecha))}</strong> ${a.fuente ? link(a.fuente, a.evento) : esc(a.evento)}${a.porque ? `<br><span class="hint">${esc(a.porque)}</span>` : ''}</li>`).join('')}</ul></section>` : '';
  const hist = lista(historial).slice(-10).reverse();
  const tablaHist = hist.length > 1 ? `<details class="vig-bloque"><summary>Los últimos informes</summary><div class="table-wrap"><table class="breakdown"><thead><tr><th scope="col">Informe</th><th scope="col">Blue</th><th scope="col">Tu vuelta</th><th scope="col">Riesgo país</th><th scope="col">Presión</th></tr></thead><tbody>${hist.map((h) => `<tr><th scope="row">${esc(fecha(h.dia))} ${h.momento === 'tarde' ? 'tarde' : 'mañana'}</th><td>${signo(h.brechas?.blue ?? null)}</td><td>${signo(h.brechas?.vuelta ?? null)}</td><td>${h.riesgo ?? '—'}</td><td>${esc(PRESION[h.presion] ?? '—')}</td></tr>`).join('')}</tbody></table></div></details>` : '';
  return `${viejo}
    <div class="vig-cabeza ${esc(p.nivel ?? '')}" data-testid="vig-presion">
      <p class="vig-titulo">Presión sobre el dólar: <strong>${esc(PRESION[p.nivel] ?? '—')}</strong> <span class="unit">${p.puntos ?? 0} de ${p.max ?? 0} puntos</span></p>
      <p>${esc(p.texto ?? '')}</p>
      <p class="hint">Informe de la ${inf.momento === 'tarde' ? 'tarde' : 'mañana'} · ${esc(CUANDO.format(new Date(inf.generado)))}. Se actualiza solo a las 9:30 y a las 16:30.</p>
    </div>
    ${v ? `<p class="vig-vuelta" data-testid="vig-vuelta"><strong>Tu vuelta:</strong> oficial $ ${n(v.oficial)} → ${esc(v.donde)} paga $ ${n(v.mejorVenta)} por USDT: <strong>${signo(v.pctBruto)}</strong> antes del % que pagás por los USDT.</p>` : ''}
    <ul class="vig-sems">${sem}</ul>
    ${brechas ? `<section class="vig-bloque"><h3>Brechas contra el oficial</h3><div class="table-wrap"><table class="breakdown"><thead><tr><th scope="col">Dólar</th><th scope="col">Brecha</th><th scope="col">Hace 1 semana</th><th scope="col">Cambio</th></tr></thead><tbody>${brechas}</tbody></table></div>
      <p class="hint">Oficial $ ${n(d.oficial?.venta)} (venta). Blue, MEP y CCL: venta contra venta. «Tu vuelta»: lo que te pagan por el dólar cripto contra lo que pagás el oficial.</p></section>` : ''}
    ${lectura}
    ${agenda}
    ${tablaHist}
    ${lista(inf.errores).length ? `<p class="hint">Faltaron datos: ${esc(lista(inf.errores).join('; '))}.</p>` : ''}
    <details class="vig-bloque"><summary>Cómo funciona</summary>
      <p>Dos veces por día una tarea automática baja los dólares (DolarAPI), el histórico y el riesgo país (ArgentinaDatos), los datos del Banco Central (reservas, banda cambiaria, compras, tasa), la inflación y los precios del USDT en los P2P (CriptoYa). Con reglas fijas, a la vista en cada semáforo, calcula qué indicadores están en zona de presión. Después Claude busca las noticias del día y lo que el mercado espera (futuros, REM del BCRA, consultoras) y lo resume con sus fuentes. El aviso te llega por Telegram.</p>
      <p>No es una predicción ni un consejo de inversión: es lo que dicen los datos y las fuentes ese día.</p>
    </details>`;
}

/**
 * @param {{root: HTMLElement, fetch?: typeof fetch, base?: string, ahora?: () => Date}} deps
 */
export function crearVigia({ root, fetch: f = globalThis.fetch?.bind(globalThis), base = document.baseURI, ahora = () => new Date() }) {
  let cargado = false;
  async function cargar() {
    root.setAttribute('aria-busy', 'true');
    try {
      const pedir = async (archivo) => { const r = await f(new URL(`vigia/datos/${archivo}`, base), { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
      const [inf, hist] = await Promise.all([pedir('ultimo.json'), pedir('historial.json').catch(() => [])]);
      root.innerHTML = htmlVigia(inf, { ahora: ahora(), historial: hist });
      cargado = true;
    } catch {
      root.innerHTML = cargado ? root.innerHTML : '<p class="hint" data-testid="vig-error">No pude traer el informe del vigía (¿sin internet, o todavía no corrió la primera vez?). Probá de nuevo en un rato.</p>';
    } finally {
      root.removeAttribute('aria-busy');
    }
  }
  root.innerHTML = '<p class="hint">Cargando el informe del vigía…</p>';
  return { cargar };
}
