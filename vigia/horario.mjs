// Vigía: cuándo sigue una corrida automática (pura, con pruebas).
// El disparo principal es el servidor de KERO a las 9:28 y 16:28 (hora de Buenos Aires; ver vigia/servidor/).
// Los horarios programados de GitHub quedan de respaldo, pero GitHub los corre con horas de atraso o no los corre
// (semana del 2/12/2026: a la 1, a las 4, a las 6 de la mañana, nunca a las 9:30). Por eso una corrida automática sólo
// sigue si está dentro de la ventana de su momento y si todavía no salió el informe automático de ese momento hoy:
// así no llegan avisos de madrugada ni repetidos. Las corridas a mano (Run workflow o la compu) siempre siguen.

/** Ventanas en hora de Buenos Aires: [desde, hasta). */
export const VENTANAS = { manana: [9, 13], tarde: [16, 20] };

/** Hora de Buenos Aires (UTC−3, sin horario de verano) con minutos como fracción: 9:30 → 9,5. */
export const horaAR = (d) => ((d.getUTCHours() + 21) % 24) + d.getUTCMinutes() / 60;

/** Momento según la hora: desde las 14 de Buenos Aires es «tarde». */
export const momentoDe = (d) => (d.getUTCHours() >= 17 ? 'tarde' : 'manana');

export function enVentana(ahora, momento) {
  const v = VENTANAS[momento];
  if (!v) return false;
  const h = horaAR(ahora);
  return h >= v[0] && h < v[1];
}

/** ¿Ya hay un informe AUTOMÁTICO de ese día y momento? (los de antes de este cambio no cuentan: no tienen `auto`). */
export const yaSalio = (historial, dia, momento) =>
  Array.isArray(historial) && historial.some((e) => e?.auto === true && e.dia === dia && e.momento === momento);

/** ¿Sigue una corrida automática? → { sigue, motivo } */
export function decidirAutomatica({ ahora, momento, dia, historial }) {
  if (!enVentana(ahora, momento)) {
    const [a, b] = VENTANAS[momento] ?? [0, 0];
    return { sigue: false, motivo: `fuera de horario (el informe de la ${momento === 'tarde' ? 'tarde' : 'mañana'} sale entre las ${a} y las ${b}, hora de Buenos Aires)` };
  }
  if (yaSalio(historial, dia, momento)) return { sigue: false, motivo: `ya salió el informe de la ${momento === 'tarde' ? 'tarde' : 'mañana'} de hoy` };
  return { sigue: true, motivo: null };
}
