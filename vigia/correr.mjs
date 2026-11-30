#!/usr/bin/env node
// Vigía: una corrida completa. La lanza la tarea automática de GitHub (9:30 y 16:30) o a mano:
//   node vigia/correr.mjs --momento manana|tarde [--sin-claude] [--leer-igual] [--sin-telegram] [--salida vigia/datos]
// A la tarde reusa la lectura de noticias de la mañana (--leer-igual la fuerza).
// Claves (nunca en el código): ANTHROPIC_API_KEY (lectura de noticias; si falta, el informe sale sin lectura),
// TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID (aviso; si faltan, no se manda).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { bajarDatos } from './fuentes.mjs';
import { armarInforme, diaAR } from './senales.mjs';
import { armarAgenda } from './agenda.mjs';
import { mensaje, enviar } from './telegram.mjs';

const MAX_HISTORIAL = 240; // ~4 meses de dos informes por día

const args = process.argv.slice(2);
const opcion = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const momento = opcion('--momento') === 'tarde' ? 'tarde' : opcion('--momento') === 'manana' ? 'manana' : (new Date().getUTCHours() >= 17 ? 'tarde' : 'manana');
const salida = opcion('--salida') ?? join('vigia', 'datos');

const ahora = new Date();
const hoy = diaAR(ahora);
console.log(`Vigía ${hoy} (${momento})`);
const datos = await bajarDatos(hoy);
const informe = armarInforme(datos, { ahora, momento });

// Las noticias se leen una sola vez por día (a la mañana), para que no cueste el doble. A la tarde se reusa la
// lectura de la mañana del mismo día; si no hay (falló o es el primer informe), se lee igual.
let previo = null;
try { previo = JSON.parse(readFileSync(join(salida, 'ultimo.json'), 'utf8')); } catch { previo = null; }
const reusar = momento === 'tarde' && !args.includes('--leer-igual') && previo?.dia === hoy && previo?.lectura ? previo : null;

let encontrados = [];
if (reusar) {
  informe.lectura = reusar.lectura;
  informe.fuentes = reusar.fuentes ?? [];
  informe.lecturaDe = reusar.lecturaDe ?? reusar.generado;
  encontrados = reusar.lectura.agenda ?? [];
  console.log('Lectura: la de la mañana (no se vuelve a leer).');
} else if (process.env.ANTHROPIC_API_KEY && !args.includes('--sin-claude')) {
  try {
    const { leerMercado } = await import('./lectura.mjs');
    const r = await leerMercado(informe);
    informe.lectura = r.lectura;
    informe.fuentes = r.fuentes;
    informe.lecturaDe = informe.generado;
    encontrados = r.lectura.agenda;
    if (r.diag?.length) console.log(`Búsqueda: ${r.diag.join(' | ')}`);
    if (args.includes('--ver-notas')) console.log(String(r.notas ?? '').slice(0, 3000));
    console.log(`Lectura: ${r.uso.busquedas} búsquedas, ${r.uso.entrada} tokens de entrada, ${r.uso.salida} de salida.`);
  } catch (e) {
    informe.lectura = null;
    informe.lecturaError = String(e?.message ?? 'error').slice(0, 200);
    console.log(`Sin lectura: ${informe.lecturaError}`);
  }
} else {
  informe.lectura = null;
  informe.lecturaError = process.env.ANTHROPIC_API_KEY ? 'desactivada en esta corrida' : 'pedile a Claude «reporte diario» en el chat';
}
informe.agenda = armarAgenda(hoy, { feriados: datos.feriados, encontrados });

mkdirSync(salida, { recursive: true });
writeFileSync(join(salida, 'ultimo.json'), `${JSON.stringify(informe, null, 1)}\n`);
// Historial chiquito: para ver cómo vienen las brechas y la presión día a día
const rutaHist = join(salida, 'historial.json');
let hist = [];
try { hist = existsSync(rutaHist) ? JSON.parse(readFileSync(rutaHist, 'utf8')) : []; } catch { hist = []; }
if (!Array.isArray(hist)) hist = [];
hist.push({
  generado: informe.generado, dia: informe.dia, momento,
  brechas: Object.fromEntries(informe.brechas.map((b) => [b.id, b.pct])),
  oficial: informe.dolares.oficial?.venta ?? null, blue: informe.dolares.blue?.venta ?? null, p2p: informe.vuelta?.mejorVenta ?? null,
  riesgo: informe.riesgo?.valor ?? null, presion: informe.presion.nivel, puntos: informe.presion.puntos, sesgo: informe.lectura?.sesgo?.direccion ?? null,
});
writeFileSync(rutaHist, `${JSON.stringify(hist.slice(-MAX_HISTORIAL))}\n`);
console.log(`Presión ${informe.presion.nivel} (${informe.presion.puntos}/${informe.presion.max}). Errores: ${informe.errores.length ? informe.errores.join('; ') : 'ninguno'}.`);

if (!args.includes('--sin-telegram')) {
  const r = await enviar(mensaje(informe), { token: process.env.TELEGRAM_BOT_TOKEN, chatId: process.env.TELEGRAM_CHAT_ID });
  console.log(r.ok ? 'Aviso enviado por Telegram.' : `Telegram: ${r.error}`);
}
