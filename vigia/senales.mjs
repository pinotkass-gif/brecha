// Vigía del mercado cambiario (pedido 30/11/2026: "un vigía que todos los días consulte las cotizaciones, revise las
// novedades del mercado y prevea con más certeza las tendencias… nada de Nostradamus, sino lo que el mercado espera").
// Esta parte es PURA: con los datos ya bajados (fuentes.mjs) arma el informe: dólares, brechas contra hace una semana,
// Banco Central (reservas, banda cambiaria, compras, tasa), riesgo país, inflación y unos semáforos con reglas fijas y
// a la vista. Los semáforos NO predicen: dicen qué indicadores están en zona de presión sobre el dólar y por qué.

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const pct = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? r2((a / b - 1) * 100) : null);
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : null);

/** Nombres de los dólares de DolarAPI. */
export const DOLARES = { oficial: 'Oficial', blue: 'Blue', bolsa: 'MEP', contadoconliqui: 'CCL', mayorista: 'Mayorista', cripto: 'Cripto', tarjeta: 'Tarjeta' };

/** DolarAPI /v1/dolares → { id: {compra, venta, fecha} } (sólo lo que tiene forma válida). */
export function leerDolares(lista) {
  const out = {};
  if (!Array.isArray(lista)) return out;
  for (const d of lista) {
    if (!d || !(d.casa in DOLARES)) continue;
    const compra = num(d.compra); const venta = num(d.venta);
    if (compra === null && venta === null) continue;
    out[d.casa] = { compra, venta, fecha: typeof d.fechaActualizacion === 'string' ? d.fechaActualizacion : null };
  }
  return out;
}

/** Serie [{fecha, ...}] → el último valor con fecha ≤ `hasta` (AAAA-MM-DD), o null. */
export function valorAl(serie, hasta, campo = 'venta') {
  if (!Array.isArray(serie)) return null;
  let mejor = null;
  for (const x of serie) {
    if (!x || typeof x.fecha !== 'string' || x.fecha.slice(0, 10) > hasta) continue;
    const v = num(x[campo]);
    if (v === null) continue;
    if (!mejor || x.fecha > mejor.fecha) mejor = { fecha: x.fecha.slice(0, 10), valor: v };
  }
  return mejor;
}

const diaMenos = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** Fecha argentina AAAA-MM-DD de un instante. */
export const diaAR = (d) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);

/**
 * Brechas contra el oficial (lo que pagás en el banco): hoy y hace una semana.
 *   blue, MEP y CCL: precio de venta contra venta del oficial (la brecha de siempre).
 *   «tu vuelta»: lo que te pagan por el dólar cripto (compra) contra lo que pagás el oficial (venta).
 */
export function calcularBrechas(dolares, historicos, hoy) {
  const semana = diaMenos(hoy, 7);
  const of = dolares.oficial?.venta;
  const ofAntes = valorAl(historicos.oficial, semana, 'venta')?.valor ?? null;
  const fila = (id, nombre, hoyV, antesV, nota) => {
    const p = pct(hoyV, of);
    const antes = pct(antesV, ofAntes);
    return { id, nombre, precio: hoyV, pct: p, pctSemana: antes, cambio: p !== null && antes !== null ? r2(p - antes) : null, nota };
  };
  return [
    fila('blue', 'Blue', dolares.blue?.venta, valorAl(historicos.blue, semana, 'venta')?.valor, 'venta del blue contra venta del oficial'),
    fila('mep', 'MEP', dolares.bolsa?.venta, valorAl(historicos.bolsa, semana, 'venta')?.valor, 'venta del MEP contra venta del oficial'),
    fila('ccl', 'CCL', dolares.contadoconliqui?.venta, valorAl(historicos.contadoconliqui, semana, 'venta')?.valor, 'venta del CCL contra venta del oficial'),
    fila('vuelta', 'Tu vuelta (oficial → cripto)', dolares.cripto?.compra, valorAl(historicos.cripto, semana, 'compra')?.valor, 'lo que te pagan por el dólar cripto contra lo que pagás el oficial'),
  ].filter((b) => b.pct !== null);
}

/** BCRA v4 → { id: [{fecha, valor}] } ordenado de la más nueva a la más vieja. */
export function leerBcra(respuestas) {
  const out = {};
  for (const [id, j] of Object.entries(respuestas ?? {})) {
    const det = j?.results?.[0]?.detalle;
    if (!Array.isArray(det)) continue;
    out[id] = det.map((x) => ({ fecha: String(x.fecha).slice(0, 10), valor: num(x.valor) }))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && x.valor !== null).sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
  return out;
}

/** Ids de las series del BCRA (API de estadísticas v4). */
export const BCRA = { reservas: 1, mayorista: 5, bandaInferior: 1187, bandaSuperior: 1188, plazoFijo30: 1207, comprasDivisas: 78 };

const diaMas = (dia, n) => diaMenos(dia, -n);
const esFinde = (dia) => [0, 6].includes(new Date(`${dia}T12:00:00Z`).getUTCDay());

/** ¿Es el último día hábil de su mes? (sin sábados, domingos ni feriados) */
export function esUltimoHabil(dia, feriados = new Set()) {
  let d = dia;
  do d = diaMas(d, 1); while (esFinde(d) || feriados.has(d));
  return d.slice(0, 7) !== dia.slice(0, 7);
}

/** Días sin bancos: AAAA-MM-DD de los feriados de ArgentinaDatos. */
export const diasFeriados = (lista) => new Set((Array.isArray(lista) ? lista : []).map((f) => String(f?.fecha ?? '').slice(0, 10)).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)));

/** Un dato del BCRA más viejo que esto no prende el semáforo (el BCRA publica con 2 a 4 días hábiles de atraso). */
export const BCRA_VIEJO_DIAS = 10;

/**
 * Resumen del BCRA. Las series llegan con días de atraso, así que todo se mide contra la fecha del ÚLTIMO DATO
 * (no contra hoy) y se dice esa fecha. Reservas: el último día hábil de cada mes bajan USD 1.400–1.600 M por un
 * movimiento técnico de los bancos y vuelven al día siguiente (julio a noviembre de 2026, serie 1): ese día no se usa
 * para el semáforo (se muestra aparte en `finDeMes`).
 */
export function resumirBcra(b, hoy, { feriados = new Set() } = {}) {
  const ultimo = (id) => b[id]?.[0] ?? null;
  const res = b[BCRA.reservas] ?? [];
  const sinFinDeMes = (x) => !esUltimoHabil(x.fecha, feriados);
  const ref = res.find(sinFinDeMes) ?? res[0] ?? null;
  const resAntes = ref ? res.find((x) => x.fecha <= diaMenos(ref.fecha, 7) && sinFinDeMes(x)) ?? null : null;
  const may = ultimo(BCRA.mayorista);
  const techo = ultimo(BCRA.bandaSuperior);
  const piso = ultimo(BCRA.bandaInferior);
  const pf = ultimo(BCRA.plazoFijo30);
  const serieC = b[BCRA.comprasDivisas] ?? [];
  const hastaC = serieC[0]?.fecha ?? null;
  const compras = hastaC ? serieC.filter((x) => x.fecha > diaMenos(hastaC, 7)) : [];
  return {
    reservas: ref ? {
      valor: ref.valor, fecha: ref.fecha, desde: resAntes?.fecha ?? null,
      cambioSemana: resAntes ? r2(ref.valor - resAntes.valor) : null,
      finDeMes: res[0] && res[0].fecha !== ref.fecha ? { fecha: res[0].fecha, valor: res[0].valor } : null,
      viejo: ref.fecha < diaMenos(hoy, BCRA_VIEJO_DIAS),
    } : null,
    mayorista: may ? { valor: r2(may.valor), fecha: may.fecha } : null,
    banda: techo ? { piso: piso?.valor ?? null, techo: techo.valor, fecha: techo.fecha, distanciaTechoPct: may ? r2((techo.valor / may.valor - 1) * 100) : null } : null,
    compras: compras.length ? { semana: r2(compras.reduce((a, x) => a + x.valor, 0)), dias: compras.length, ultima: compras[0], desde: compras.at(-1).fecha, hasta: hastaC } : null,
    plazoFijo30: pf ? { tna: pf.valor, fecha: pf.fecha } : null,
  };
}

/** Riesgo país (ArgentinaDatos): último, hace una semana y máximo de 30 días. */
export function resumirRiesgo(serie, hoy) {
  if (!Array.isArray(serie) || !serie.length) return null;
  const u = valorAl(serie, hoy, 'valor');
  if (!u) return null;
  const antes = valorAl(serie, diaMenos(hoy, 7), 'valor');
  const mes = serie.filter((x) => x?.fecha >= diaMenos(hoy, 30) && num(x.valor) !== null).map((x) => num(x.valor));
  return { valor: u.valor, fecha: u.fecha, semana: antes?.valor ?? null, cambioSemana: antes ? u.valor - antes.valor : null, max30: mes.length ? Math.max(...mes) : null };
}

/** Inflación mensual (ArgentinaDatos, % del mes). */
export function resumirInflacion(serie) {
  if (!Array.isArray(serie) || !serie.length) return null;
  const xs = serie.filter((x) => x && /^\d{4}-\d{2}/.test(x.fecha) && num(x.valor) !== null).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const u = xs.at(-1);
  return u ? { mes: u.fecha.slice(0, 7), valor: num(u.valor), anterior: xs.at(-2) ? num(xs.at(-2).valor) : null } : null;
}

/**
 * Semáforos con reglas fijas (las mismas todos los días, escritas acá para que se puedan revisar).
 * rojo = presión fuerte sobre el dólar; amarillo = atención; verde = tranquilo.
 */
export const REGLAS = {
  blue: { amarillo: 1.5, rojo: 3, texto: 'Brecha blue: menos de 1,5 % tranquilo, desde 3 % presión.' },
  ccl: { amarillo: 3, rojo: 8, texto: 'Brecha CCL (dólar para sacar afuera): menos de 3 % tranquilo, desde 8 % presión.' },
  riesgo: { amarillo: 800, rojo: 1000, subaSemanaPct: 10, texto: 'Riesgo país: menos de 800 tranquilo, desde 1.000 presión; si sube más de 10 % en una semana, al menos amarillo.' },
  banda: { amarillo: 15, rojo: 5, texto: 'Distancia del mayorista al techo de la banda: más de 15 % tranquilo, menos de 5 % presión (el BCRA tendría que vender).' },
  reservas: { amarillo: -500, rojo: -1500, texto: 'Reservas en la semana: si caen más de USD 500 millones, atención; más de 1.500, presión.' },
  tasa: { amarillo: 0, rojo: -1, texto: 'Tasa real: plazo fijo a 30 días por mes menos la inflación del último mes. Negativa = el peso no rinde y empuja a comprar dólares.' },
};

export function semaforos({ brechas, bcra, riesgo, inflacion }) {
  const out = [];
  const fmt = (x, d = 2) => (x === null || x === undefined ? '—' : x.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const signo = (x) => (x > 0 ? `+${fmt(x)}` : fmt(x));
  const b = (id) => brechas.find((x) => x.id === id);
  const blue = b('blue');
  if (blue) {
    const n = blue.pct >= REGLAS.blue.rojo ? 'rojo' : blue.pct >= REGLAS.blue.amarillo ? 'amarillo' : 'verde';
    out.push({ id: 'blue', titulo: 'Brecha blue', nivel: n, texto: `El blue está ${signo(blue.pct)} % arriba del oficial${blue.pctSemana !== null ? ` (hace una semana ${signo(blue.pctSemana)} %)` : ''}.`, regla: REGLAS.blue.texto });
  }
  const ccl = b('ccl');
  if (ccl) {
    const n = ccl.pct >= REGLAS.ccl.rojo ? 'rojo' : ccl.pct >= REGLAS.ccl.amarillo ? 'amarillo' : 'verde';
    out.push({ id: 'ccl', titulo: 'Brecha CCL', nivel: n, texto: `El CCL está ${signo(ccl.pct)} % arriba del oficial${ccl.pctSemana !== null ? ` (hace una semana ${signo(ccl.pctSemana)} %)` : ''}.`, regla: REGLAS.ccl.texto });
  }
  if (riesgo) {
    let n = riesgo.valor >= REGLAS.riesgo.rojo ? 'rojo' : riesgo.valor >= REGLAS.riesgo.amarillo ? 'amarillo' : 'verde';
    const subaPct = riesgo.semana ? (riesgo.valor / riesgo.semana - 1) * 100 : 0;
    if (n === 'verde' && subaPct > REGLAS.riesgo.subaSemanaPct) n = 'amarillo';
    out.push({ id: 'riesgo', titulo: 'Riesgo país', nivel: n, texto: `${riesgo.valor.toLocaleString('es-AR')} puntos${riesgo.semana ? ` (hace una semana ${riesgo.semana.toLocaleString('es-AR')})` : ''}${riesgo.max30 && riesgo.max30 > riesgo.valor ? `; el máximo del último mes fue ${riesgo.max30.toLocaleString('es-AR')}` : ''}.`, regla: REGLAS.riesgo.texto });
  }
  if (bcra.banda?.distanciaTechoPct !== null && bcra.banda?.distanciaTechoPct !== undefined) {
    const d = bcra.banda.distanciaTechoPct;
    const n = d < REGLAS.banda.rojo ? 'rojo' : d < REGLAS.banda.amarillo ? 'amarillo' : 'verde';
    out.push({ id: 'banda', titulo: 'Banda cambiaria', nivel: n, texto: `El mayorista ($ ${fmt(bcra.mayorista.valor)}) está ${fmt(d)} % debajo del techo de la banda ($ ${fmt(bcra.banda.techo)}).`, regla: REGLAS.banda.texto });
  }
  const res = bcra.reservas;
  if (res && !res.viejo && res.cambioSemana !== null && res.cambioSemana !== undefined) {
    const c = res.cambioSemana;
    const n = c <= REGLAS.reservas.rojo ? 'rojo' : c <= REGLAS.reservas.amarillo ? 'amarillo' : 'verde';
    const mill = (x) => Math.abs(x).toLocaleString('es-AR', { maximumFractionDigits: 0 });
    const co = bcra.compras;
    const compras = !co ? ''
      : ` Del ${ddmm(co.desde)} al ${ddmm(co.hasta)} (último dato de compras) el BCRA ${co.semana > 0 ? `compró USD ${mill(co.semana)} millones en el mercado` : co.semana < 0 ? `vendió USD ${mill(co.semana)} millones` : 'no compró dólares en el mercado'}.`;
    const fin = res.finDeMes
      ? ` El dato del ${ddmm(res.finDeMes.fecha)} (USD ${fmt(res.finDeMes.valor / 1000, 1)} mil millones) no se cuenta: el último día hábil de cada mes las reservas bajan por un movimiento técnico de los bancos y vuelven al día siguiente.`
      : '';
    out.push({ id: 'reservas', titulo: 'Reservas del BCRA', nivel: n, texto: `USD ${fmt(res.valor / 1000, 1)} mil millones al ${ddmm(res.fecha)} (último dato del BCRA; lo publica con unos días de atraso). Contra el ${ddmm(res.desde)} ${c >= 0 ? 'subieron' : 'bajaron'} USD ${mill(c)} millones.${compras}${fin}`, regla: REGLAS.reservas.texto });
  }
  if (bcra.plazoFijo30 && inflacion) {
    const mensual = bcra.plazoFijo30.tna / 12;
    const real = r2(mensual - inflacion.valor);
    const n = real < REGLAS.tasa.rojo ? 'rojo' : real < REGLAS.tasa.amarillo ? 'amarillo' : 'verde';
    out.push({ id: 'tasa', titulo: 'Tasa contra inflación', nivel: n, texto: `Plazo fijo a 30 días: ${fmt(bcra.plazoFijo30.tna)} % anual (${fmt(mensual)} % por mes); inflación de ${mesTexto(inflacion.mes)}: ${fmt(inflacion.valor, 1)} %. Tasa real ${signo(real)} % por mes.`, regla: REGLAS.tasa.texto });
  }
  return out;
}

/** "2026-11-30" → "30/11". */
const ddmm = (dia) => (typeof dia === 'string' && dia.length >= 10 ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : '—');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "2026-10" → "octubre". */
export const mesTexto = (m) => MESES[Number(m.slice(5, 7)) - 1] ?? m;

/** Presión sobre el dólar: rojo = 2 puntos, amarillo = 1. Alta = más de la mitad del máximo; media = desde un cuarto. */
export function presion(semas) {
  const puntos = semas.reduce((a, s) => a + (s.nivel === 'rojo' ? 2 : s.nivel === 'amarillo' ? 1 : 0), 0);
  const max = semas.length * 2;
  const nivel = !semas.length ? 'sin_datos' : puntos > max / 2 ? 'alta' : puntos >= max / 4 ? 'media' : 'baja';
  const rojos = semas.filter((s) => s.nivel === 'rojo').map((s) => s.titulo);
  const amarillos = semas.filter((s) => s.nivel === 'amarillo').map((s) => s.titulo);
  const texto = !semas.length ? 'No hay datos suficientes.'
    : `${puntos} de ${max} puntos.${rojos.length ? ` En rojo: ${rojos.join(', ')}.` : ''}${amarillos.length ? ` En amarillo: ${amarillos.join(', ')}.` : ''}${!rojos.length && !amarillos.length ? ' Todo en verde.' : ''}`;
  return { nivel, puntos, max, texto };
}

/** Tu vuelta: oficial → cripto, en números para USD 1.000 (sin el % de los USDT, que depende de dónde los consigas). */
export function tuVuelta(dolares, p2p) {
  const of = dolares.oficial?.venta;
  const cr = p2p?.mejor?.precio ?? dolares.cripto?.compra;
  if (!of || !cr) return null;
  return { oficial: of, mejorVenta: cr, donde: p2p?.mejor?.nombre ?? 'dólar cripto (DolarAPI)', pctBruto: pct(cr, of) };
}

/** Arma el informe completo con lo que llegó (lo que falta queda en `errores`, nunca inventado). */
export function armarInforme(datos, { ahora = new Date(), momento = 'manana' } = {}) {
  const hoy = diaAR(ahora);
  const dolares = leerDolares(datos.dolares);
  const brechas = calcularBrechas(dolares, datos.historicos ?? {}, hoy);
  const bcra = resumirBcra(leerBcra(datos.bcra), hoy, { feriados: diasFeriados(datos.feriados) });
  const riesgo = resumirRiesgo(datos.riesgo, hoy);
  const inflacion = resumirInflacion(datos.inflacion);
  const semas = semaforos({ brechas, bcra, riesgo, inflacion });
  const errores = [...(datos.errores ?? [])];
  if (bcra.reservas?.viejo) errores.push(`Reservas del BCRA: el último dato es del ${ddmm(bcra.reservas.fecha)}, muy viejo para el semáforo`);
  return {
    version: 1, generado: ahora.toISOString(), dia: hoy, momento,
    dolares, p2p: datos.p2p ?? null, brechas, bcra, riesgo, inflacion,
    semaforos: semas, presion: presion(semas), vuelta: tuVuelta(dolares, datos.p2p),
    errores,
  };
}
