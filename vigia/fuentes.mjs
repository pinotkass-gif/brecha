// Vigía: baja los datos de fuentes públicas y gratuitas (sin claves). Si una falla, sigue con las demás y lo anota.
//   DolarAPI (dólares de hoy), ArgentinaDatos (histórico, riesgo país, inflación, feriados), BCRA (estadísticas v4:
//   reservas, mayorista, banda cambiaria, compras de divisas, tasa de plazo fijo) y CriptoYa (USDT en los P2P).
import { BCRA } from './senales.mjs';

const NOMBRES_P2P = { binancep2p: 'Binance P2P', bybitp2p: 'Bybit P2P', okexp2p: 'OKX P2P', bitgetp2p: 'Bitget P2P', kucoinp2p: 'KuCoin P2P', mexcp2p: 'MEXC P2P', bingxp2p: 'BingX P2P', lemoncashp2p: 'Lemon P2P', eldoradop2p: 'El Dorado P2P' };
const diaMenos = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

async function json(url, { fetch: f = globalThis.fetch, ms = 20000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await f(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`respondió ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/** Los P2P que más pagan por el USDT (CriptoYa, con comisiones; vendiendo 1.000 USDT). */
export function mejoresP2P(cy) {
  const filas = Object.entries(cy ?? {}).filter(([id, v]) => id in NOMBRES_P2P && Number(v?.totalBid) > 0)
    .map(([id, v]) => ({ id, nombre: NOMBRES_P2P[id], precio: Math.round(Number(v.totalBid) * 100) / 100 }))
    .sort((a, b) => b.precio - a.precio);
  // Un P2P que paga menos del 90 % del mejor tiene el dato roto o viejo (pasó con HTX): afuera
  const tope = filas[0]?.precio ?? 0;
  const ok = filas.filter((x) => x.precio >= tope * 0.9);
  return ok.length ? { mejor: ok[0], top: ok.slice(0, 5), binance: ok.find((x) => x.id === 'binancep2p') ?? null } : null;
}

/** Baja todo. hoy = AAAA-MM-DD (Argentina). */
export async function bajarDatos(hoy, { fetch: f = globalThis.fetch } = {}) {
  const errores = [];
  const intentar = async (nombre, fn) => {
    try { return await fn(); } catch (e) { errores.push(`${nombre}: ${e?.name === 'AbortError' ? 'no respondió a tiempo' : e?.message ?? 'error'}`); return null; }
  };
  const AD = 'https://api.argentinadatos.com/v1';
  const desde = diaMenos(hoy, 40);
  const casas = ['oficial', 'blue', 'bolsa', 'contadoconliqui', 'cripto'];
  const [dolares, historicos, riesgo, inflacion, feriados, cy, ...bcra] = await Promise.all([
    intentar('DolarAPI', () => json('https://dolarapi.com/v1/dolares', { fetch: f })),
    Promise.all(casas.map((c) => intentar(`Histórico ${c}`, async () => (await json(`${AD}/cotizaciones/dolares/${c}`, { fetch: f })).filter((x) => x.fecha >= desde)))),
    intentar('Riesgo país', async () => (await json(`${AD}/finanzas/indices/riesgo-pais`, { fetch: f })).filter((x) => x.fecha >= desde)),
    intentar('Inflación', async () => (await json(`${AD}/finanzas/indices/inflacion`, { fetch: f })).slice(-13)),
    intentar('Feriados', async () => {
      const anio = Number(hoy.slice(0, 4));
      const a = await json(`${AD}/feriados/${anio}`, { fetch: f });
      const b = await json(`${AD}/feriados/${anio + 1}`, { fetch: f }).catch(() => []);
      return [...a, ...b];
    }),
    intentar('CriptoYa', () => json('https://criptoya.com/api/usdt/ars/1000', { fetch: f })),
    ...Object.values(BCRA).map((id) => intentar(`BCRA ${id}`, async () => [id, await json(`https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/${id}?desde=${desde}&hasta=${hoy}`, { fetch: f })])),
  ]);
  return {
    dolares,
    historicos: Object.fromEntries(casas.map((c, i) => [c, historicos[i] ?? []])),
    riesgo, inflacion, feriados: feriados ?? [],
    p2p: mejoresP2P(cy),
    bcra: Object.fromEntries(bcra.filter(Boolean)),
    errores,
  };
}
