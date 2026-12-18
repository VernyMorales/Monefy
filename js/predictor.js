/**
 * MONEFY — Motor Predictivo de Gasto Variable (entrenado con 23 meses completos 2025–2026, 1.865 registros)
 *
 * Características del modelo:
 * 1. Excluye todos los rubros que ya están en gastosFijos (Alquiler, Carro, Limpieza, Servicios, Baggy, Pelo)
 *    para nunca duplicar salidas.
 * 2. Pondera recencia (55% últimos 6 meses, 30% semestre previo, 15% año anterior).
 * 3. Aplica índice estacional mensual (regularizado con shrinkage Bayesiano) + curva real por día de semana
 *    (Vie 1.41x, Dom 1.24x, Sáb 1.14x vs Lun 0.61x) + curva intrames según el corte del día 9
 *    (días 1-9 concentran solo 22.8% del gasto; días 10-18 post-corte y quincena suben a 1.22x).
 * 4. Se auto-ajusta conforme se completen meses nuevos en ledger/AAAA-MM.
 */

import { diasEnMes, parseISO, ymDeFecha } from "./format.js";

export const MODELO_BASE_2025_2026 = {
  escenariosBaseCRC: {
    austero: 647585,   // Percentil 25 histórico mensual variable
    esperado: 775043,  // Media ponderada por recencia (2025–2026)
    pesado: 949758     // Percentil 80 histórico mensual variable
  },
  // Índices estacionales por mes calendario (1 = Ene ... 12 = Dic)
  estacionalidadMes: {
    1: 0.939,
    2: 1.017,
    3: 1.040,
    4: 0.894,
    5: 1.137,
    6: 0.843,
    7: 1.091,
    8: 1.096,
    9: 1.028,
    10: 0.882,
    11: 0.937,
    12: 1.074
  },
  // Multiplicador por día de la semana JS getDay() (0 = Dom, 1 = Lun ... 6 = Sáb)
  pesoDiaSemana: [1.241, 0.605, 0.834, 1.095, 0.680, 1.411, 1.135],
  // Presupuesto variable mensual base por categoría original de Monefy entrenado con 2025–2026 (CRC)
  presupuestoVariableCategoriasCRC: {
    "Eating out": 294902,
    "Home-Food": 182897,
    "Gifts": 77110,
    "Me": 72211,
    "Gasoline": 71014,
    "Car": 35047,
    "Uber Eats": 34133,
    "Health": 7880,
    "Entretenimiento": 7495,
    "Padel": 7495,
    "Uber": 3439,
    "Phone": 700,
    "Apartamento": 400,
    "Baggy": 0,
    "Haircut": 0,
    "Vacaciones": 0
  }
};

/**
 * Multiplicador intrames medido sobre tus cortes del día 9 y quincenas del 15:
 * - Días 1-3 (previo a pago día 4): 0.578x
 * - Días 4-9 (previo a corte día 9): 0.861x
 * - Días 10-13 (recién abre nuevo corte): 1.242x
 * - Días 14-18 (quincena del 15): 1.204x
 * - Días 19-25: 1.015x
 * - Días 26-31: 1.001x
 */
function pesoFaseDelMes(dia) {
  if (dia <= 3) return 0.578;
  if (dia <= 9) return 0.861;
  if (dia <= 13) return 1.242;
  if (dia <= 18) return 1.204;
  if (dia <= 25) return 1.015;
  return 1.001;
}

function pesoCombinadoDia(anio, mes1a12, dia) {
  const fecha = new Date(anio, mes1a12 - 1, dia, 12, 0, 0);
  const dow = fecha.getDay();
  const wDow = MODELO_BASE_2025_2026.pesoDiaSemana[dow] || 1.0;
  const wFase = pesoFaseDelMes(dia);
  return wDow * wFase;
}

/**
 * Incorpora aprendizaje continuo si ya existen meses cerrados completos en el ledger nuevo (>= 2027-01).
 */
function obtenerBaseAutoajustada(modo, todosMovimientos, ymActual) {
  const baseEntrenada =
    MODELO_BASE_2025_2026.escenariosBaseCRC[modo] ||
    MODELO_BASE_2025_2026.escenariosBaseCRC.esperado;

  const totalesPorMes = {};
  const conteosPorMes = {};
  (todosMovimientos || []).forEach((m) => {
    const ym = ymDeFecha(m.fecha);
    if (
      !ym ||
      ym >= ymActual ||
      ym <= "2026-12" ||
      m.reversado ||
      m.tipo === "traslado" ||
      m.tipo === "traslado_multimoney" ||
      m.tipo === "reverso_interes" ||
      m.fijoPagadoId ||
      m.tasa0Id ||
      m.moneda === "USD"
    ) {
      return;
    }
    totalesPorMes[ym] = (totalesPorMes[ym] || 0) + (Number(m.monto) || 0);
    conteosPorMes[ym] = (conteosPorMes[ym] || 0) + 1;
  });

  // Solo considerar meses con al menos 15 movimientos capturados como mes completo válido
  const mesesCompletos = Object.keys(totalesPorMes).filter((ym) => conteosPorMes[ym] >= 15);
  if (mesesCompletos.length === 0) return baseEntrenada;

  const promNuevos =
    mesesCompletos.reduce((acc, ym) => acc + totalesPorMes[ym], 0) / mesesCompletos.length;
  const pesoNuevos = Math.min(0.4, mesesCompletos.length * 0.1);
  return baseEntrenada * (1 - pesoNuevos) + promNuevos * pesoNuevos;
}

/**
 * Calcula el gasto variable esperado de un mes completo (con estacionalidad) para cualquier mes YYYY-MM.
 */
export function predecirGastoVariableMesCompleto(
  ym,
  modo = "esperado",
  todosMovimientos = [],
  ymActual = ym
) {
  const [, mes] = ym.split("-").map(Number);
  const base = obtenerBaseAutoajustada(modo, todosMovimientos, ymActual);
  const indiceMes = MODELO_BASE_2025_2026.estacionalidadMes[mes] || 1.0;
  return Math.round(base * indiceMes);
}

/**
 * Predice cuánto gasto variable FALTA por ocurrir desde mañana (diaHoy + 1) hasta fin de mes,
 * combinando la curva histórica (día de semana + fase post-corte/quincena) con el ritmo real del mes actual.
 */
export function predecirRestoDelMes({
  todosMovimientos = [],
  hoy,
  modo = "esperado",
  saldoLibreActualCRC = 0
}) {
  const fechaHoy = parseISO(hoy);
  const anio = fechaHoy.getFullYear();
  const mes = fechaHoy.getMonth() + 1;
  const diaHoy = fechaHoy.getDate();
  const ymHoy = ymDeFecha(hoy);
  const totalDias = diasEnMes(anio, mes);

  const gastoMesModeloCRC = predecirGastoVariableMesCompleto(
    ymHoy,
    modo,
    todosMovimientos,
    ymHoy
  );

  let pesoTranscurrido = 0;
  let pesoRestante = 0;
  for (let d = 1; d <= totalDias; d++) {
    const w = pesoCombinadoDia(anio, mes, d);
    if (d <= diaHoy) pesoTranscurrido += w;
    else pesoRestante += w;
  }
  const pesoTotal = pesoTranscurrido + pesoRestante || 1;
  const fraccionTranscurrida = pesoTranscurrido / pesoTotal;
  const fraccionRestante = pesoRestante / pesoTotal;

  // Verificar si el ledger del mes actual ya tiene suficientes días completos desde el día 1 para mezclar ritmo real
  let gastoRealLedgerMesCRC = 0;
  let cantMovsMes = 0;
  (todosMovimientos || []).forEach((m) => {
    if (
      ymDeFecha(m.fecha) === ymHoy &&
      !m.reversado &&
      m.tipo !== "traslado" &&
      m.tipo !== "traslado_multimoney" &&
      m.tipo !== "reverso_interes" &&
      !m.fijoPagadoId &&
      !m.tasa0Id &&
      m.moneda !== "USD"
    ) {
      gastoRealLedgerMesCRC += Number(m.monto) || 0;
      cantMovsMes++;
    }
  });

  // En meses posteriores a dic 2026 (cuando el ledger cubre desde el día 1), mezclamos hasta un 35% del ritmo real observado
  let proyecciónTotalAjustada = gastoMesModeloCRC;
  if (ymHoy > "2026-12" && diaHoy >= 8 && cantMovsMes >= 5 && fraccionTranscurrida > 0.2) {
    const ritmoObservadoExtrapolado = gastoRealLedgerMesCRC / fraccionTranscurrida;
    // Acotar extrapolación entre 0.6x y 1.6x para evitar saltos bruscos por una compra grande
    const acotado = Math.max(
      gastoMesModeloCRC * 0.6,
      Math.min(gastoMesModeloCRC * 1.6, ritmoObservadoExtrapolado)
    );
    const pesoObservado = Math.min(0.35, fraccionTranscurrida * 0.45);
    proyecciónTotalAjustada =
      gastoMesModeloCRC * (1 - pesoObservado) + acotado * pesoObservado;
  }

  const gastoVariableRestanteCRC = Math.round(proyecciónTotalAjustada * fraccionRestante);
  const libreDinamicoPredichoCRC = saldoLibreActualCRC - gastoVariableRestanteCRC;

  return {
    modo,
    gastoMesModeloCRC: Math.round(proyecciónTotalAjustada),
    gastoVariableRestanteCRC,
    fraccionRestantePct: fraccionRestante * 100,
    diasRestantesMes: Math.max(0, totalDias - diaHoy),
    libreDinamicoPredichoCRC
  };
}
