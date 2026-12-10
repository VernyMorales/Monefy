/**
 * MONEFY — Motor Financiero (Cortes, Proyecciones, Futuro, Presupuestos, Alertas y Recomendador)
 */

import {
  anteriorDiaHabil,
  diasEnMes,
  diferenciaDias,
  fmtCRC,
  fmtFechaCorta,
  fmtMesAnio,
  fmtUSD,
  hoyISO,
  lunesDeEstaSemana,
  parseISO,
  siguienteDiaHabil,
  sumarDias,
  sumarMesesYM,
  toISO,
  ymDeFecha
} from "./format.js";
import {
  MODELO_BASE_2025_2026,
  predecirGastoVariableMesCompleto,
  predecirRestoDelMes
} from "./predictor.js";

/**
 * Determina para una tarjeta su ciclo abierto actual, su ciclo cerrado (si hay uno por pagar),
 * fechas exactas de corte y pago hábil, y su pago estimado.
 */
export function calcularTarjeta(tarjeta, config, todosMovimientos, hoy = hoyISO()) {
  const hoyDate = parseISO(hoy);
  const anio = hoyDate.getFullYear();
  const mes = hoyDate.getMonth() + 1; // 1..12
  const diaHoy = hoyDate.getDate();
  const diaCorte = Number(tarjeta.diaCorte) || 9;

  // Si hoy <= diaCorte, el corte abierto cierra ESTE mes; si hoy > diaCorte, cierra el PRÓXIMO mes.
  let corteAbiertoAnio = anio;
  let corteAbiertoMes = mes;
  if (diaHoy > diaCorte) {
    const sig = sumarMesesYM(`${anio}-${String(mes).padStart(2, "0")}`, 1);
    [corteAbiertoAnio, corteAbiertoMes] = sig.split("-").map(Number);
  }

  const ymCorteAbierto = `${corteAbiertoAnio}-${String(corteAbiertoMes).padStart(2, "0")}`;
  const fechaFinAbierto = `${ymCorteAbierto}-${String(Math.min(diaCorte, diasEnMes(corteAbiertoAnio, corteAbiertoMes))).padStart(2, "0")}`;

  // Inicio del ciclo abierto = día siguiente al corte anterior
  const ymCorteAnterior = sumarMesesYM(ymCorteAbierto, -1);
  const [antAnio, antMes] = ymCorteAnterior.split("-").map(Number);
  const fechaCorteAnterior = `${ymCorteAnterior}-${String(Math.min(diaCorte, diasEnMes(antAnio, antMes))).padStart(2, "0")}`;
  const fechaInicioAbierto = sumarDias(fechaCorteAnterior, 1);

  // Fecha de pago del ciclo abierto y del ciclo cerrado
  const fechaPagoAbierto = calcularFechaPagoTarjeta(ymCorteAbierto, tarjeta);
  const fechaPagoCerrado = calcularFechaPagoTarjeta(ymCorteAnterior, tarjeta);

  // Movimientos válidos de esta tarjeta
  const movsTarjeta = todosMovimientos.filter(
    (m) =>
      m.ultimos4 === tarjeta.ultimos4 &&
      !m.reversado &&
      m.tipo !== "reverso_interes" &&
      m.tipo !== "traslado" &&
      !m.tasa0Id
  );

  // Cálculo del acumulado en el ciclo abierto (respetando fechaSaldoBase para no duplicar)
  const baseFecha = tarjeta.fechaSaldoBase || "1970-01-01";
  const baseCaeEnAbierto = baseFecha >= fechaInicioAbierto && baseFecha <= fechaFinAbierto;

  let gastadoAbiertoCRC = baseCaeEnAbierto ? Number(tarjeta.saldoAbiertoBaseCRC) || 0 : 0;
  let gastadoAbiertoUSD = baseCaeEnAbierto ? Number(tarjeta.saldoAbiertoBaseUSD) || 0 : 0;

  movsTarjeta.forEach((m) => {
    const enRango = m.fecha >= fechaInicioAbierto && m.fecha <= fechaFinAbierto;
    const posteriorABase = !baseCaeEnAbierto || m.fecha > baseFecha;
    if (enRango && posteriorABase) {
      if (m.moneda === "USD") gastadoAbiertoUSD += Number(m.monto) || 0;
      else gastadoAbiertoCRC += Number(m.monto) || 0;
    }
  });

  // Cálculo del ciclo cerrado anterior
  const pagadoCerrado = Boolean(tarjeta.historialPagos?.[ymCorteAnterior]?.pagado);
  let cerradoCRC = 0;
  let cerradoUSD = 0;

  if (!pagadoCerrado) {
    const ymPreAnterior = sumarMesesYM(ymCorteAnterior, -1);
    const [paAnio, paMes] = ymPreAnterior.split("-").map(Number);
    const fechaInicioCerrado = sumarDias(
      `${ymPreAnterior}-${String(Math.min(diaCorte, diasEnMes(paAnio, paMes))).padStart(2, "0")}`,
      1
    );
    const baseCaeEnCerrado = baseFecha >= fechaInicioCerrado && baseFecha <= fechaCorteAnterior;
    cerradoCRC = baseCaeEnCerrado ? Number(tarjeta.saldoAbiertoBaseCRC) || 0 : Number(tarjeta.cicloCerradoCRC) || 0;
    cerradoUSD = baseCaeEnCerrado ? Number(tarjeta.saldoAbiertoBaseUSD) || 0 : Number(tarjeta.cicloCerradoUSD) || 0;

    movsTarjeta.forEach((m) => {
      const enRango = m.fecha >= fechaInicioCerrado && m.fecha <= fechaCorteAnterior;
      const posteriorABase = !baseCaeEnCerrado || m.fecha > baseFecha;
      if (enRango && posteriorABase) {
        if (m.moneda === "USD") cerradoUSD += Number(m.monto) || 0;
        else cerradoCRC += Number(m.monto) || 0;
      }
    });

    const t0Cerrado = cuotasTasa0EnCorte(config.tasaCero || [], tarjeta.ultimos4, ymCorteAnterior);
    cerradoCRC += t0Cerrado.crc;
    cerradoUSD += t0Cerrado.usd;
  }

  // Promedio diario últimos 28 días (excluyendo fijos, tasa 0 y montos inusuales >= 3x)
  const hace28 = sumarDias(hoy, -27);
  let suma28CRC = 0;
  let suma28USD = 0;
  movsTarjeta.forEach((m) => {
    if (m.fecha >= hace28 && m.fecha <= hoy && !m.esFijo && !m.inusual) {
      if (m.moneda === "USD") suma28USD += Number(m.monto) || 0;
      else suma28CRC += Number(m.monto) || 0;
    }
  });
  const promDiario28CRC = suma28CRC / 28;
  const promDiario28USD = suma28USD / 28;

  const diasParaCorte = Math.max(0, diferenciaDias(hoy, fechaFinAbierto));

  // Cuotas Tasa 0 que caen en el corte abierto
  const t0Abierto = cuotasTasa0EnCorte(config.tasaCero || [], tarjeta.ultimos4, ymCorteAbierto);

  // Gastos fijos configurados en esta tarjeta que aún faltan por cobrarse antes del corte
  const fijosPend = fijosPendientesTarjetaAntesDeCorte(
    config.gastosFijos || [],
    tarjeta.ultimos4,
    hoy,
    fechaFinAbierto
  );

  const estimadoAbiertoCRC =
    gastadoAbiertoCRC + promDiario28CRC * diasParaCorte + t0Abierto.crc + fijosPend.crc;
  const estimadoAbiertoUSD =
    gastadoAbiertoUSD + promDiario28USD * diasParaCorte + t0Abierto.usd + fijosPend.usd;

  // Próximo pago exigible (si el cerrado no está pagado, es el cerrado; si ya está pagado, es el abierto)
  const proximoEsCerrado = !pagadoCerrado && (cerradoCRC > 0 || cerradoUSD > 0);
  const fechaProximoPago = proximoEsCerrado ? fechaPagoCerrado : fechaPagoAbierto;
  const diasParaPago = diferenciaDias(hoy, fechaProximoPago);
  const diasFinanciamientoHoy = diferenciaDias(hoy, fechaPagoAbierto);

  return {
    ...tarjeta,
    ymCorteAbierto,
    ymCorteCerrado: ymCorteAnterior,
    fechaInicioAbierto,
    fechaFinAbierto,
    fechaCorteAnterior,
    fechaPagoAbierto,
    fechaPagoCerrado,
    fechaProximoPago,
    diasParaCorte,
    diasParaPago,
    diasFinanciamientoHoy,
    gastadoAbiertoCRC,
    gastadoAbiertoUSD,
    promDiario28CRC,
    promDiario28USD,
    tasa0AbiertoCRC: t0Abierto.crc,
    tasa0AbiertoUSD: t0Abierto.usd,
    fijosPendCRC: fijosPend.crc,
    fijosPendUSD: fijosPend.usd,
    estimadoAbiertoCRC,
    estimadoAbiertoUSD,
    cerradoCRC,
    cerradoUSD,
    pagadoCerrado
  };
}

export function calcularFechaPagoTarjeta(ymCorte, tarjeta) {
  const ymPago = tarjeta.pagoMesSiguiente ? sumarMesesYM(ymCorte, 1) : ymCorte;
  const [pAnio, pMes] = ymPago.split("-").map(Number);
  const diaPago = Math.min(Number(tarjeta.diaPago) || 4, diasEnMes(pAnio, pMes));
  const fechaBase = `${ymPago}-${String(diaPago).padStart(2, "0")}`;
  return toISO(siguienteDiaHabil(fechaBase));
}

export function cuotasTasa0EnCorte(planesTasa0, ultimos4, ymCorte) {
  let crc = 0;
  let usd = 0;
  (planesTasa0 || []).forEach((plan) => {
    if (plan.ultimos4 !== ultimos4) return;
    const diff = diferenciaMesesYM(plan.primerCorteYM, ymCorte);
    const nCuotas = Number(plan.numeroCuotas) || 1;
    if (diff >= 0 && diff < nCuotas) {
      const cuota = (Number(plan.montoTotal) || 0) / nCuotas;
      if (plan.moneda === "USD") usd += cuota;
      else crc += cuota;
    }
  });
  return { crc, usd };
}

function diferenciaMesesYM(ymInicio, ymActual) {
  if (!ymInicio || !ymActual) return -1;
  const [y1, m1] = ymInicio.split("-").map(Number);
  const [y2, m2] = ymActual.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

function fijosPendientesTarjetaAntesDeCorte(gastosFijos, ultimos4, hoy, fechaFinCorte) {
  let crc = 0;
  let usd = 0;
  const dCursor = parseISO(sumarDias(hoy, 1));
  const dFin = parseISO(fechaFinCorte);
  while (dCursor <= dFin) {
    const dia = dCursor.getDate();
    (gastosFijos || []).forEach((f) => {
      if (f.medio === "tc" && f.ultimos4 === ultimos4 && (f.dias || []).includes(dia)) {
        const cobro = Number(f.montoPorCobro || f.monto) || 0;
        if (f.moneda === "USD") usd += cobro;
        else crc += cobro;
      }
    });
    dCursor.setDate(dCursor.getDate() + 1);
  }
  return { crc, usd };
}

function esPosteriorAMarcaTiempo(movFecha, movHora, baseFecha, baseHora) {
  const fBase = baseFecha || "1970-01-01";
  // Si el saldo se guardó sin hora (ej. semilla inicial "2026-12-02"), asumimos fin de ese día ("23:59")
  const hBase = baseHora || "23:59";
  const hMov = movHora || "23:59";
  return `${movFecha} ${hMov}` > `${fBase} ${hBase}`;
}

/**
 * Calcula el saldo efectivo actual en Cuenta BAC (descontando de inmediato SINPE Móvil,
 * débitos y envíos hacia MultiMoney ocurridos después de actualizar manualmente el saldo).
 */
export function calcularSaldoActualCuenta(config, todosMovimientos) {
  const fechaBase = config.cuenta?.fechaActualizacion || "1970-01-01";
  const horaBase = config.cuenta?.horaActualizacion || "";
  let crc = Number(config.cuenta?.saldoCRC) || 0;
  let usd = Number(config.cuenta?.saldoUSD) || 0;

  todosMovimientos.forEach((m) => {
    if (m.reversado || !esPosteriorAMarcaTiempo(m.fecha, m.hora, fechaBase, horaBase)) return;

    if (m.tipo === "traslado_multimoney") {
      // BAC -> MultiMoney resta de BAC; MultiMoney -> BAC suma a BAC
      const factor = m.direccionMM === "desde_mm" ? 1 : -1;
      if (m.moneda === "USD") usd += factor * (Number(m.monto) || 0);
      else crc += factor * (Number(m.monto) || 0);
    } else if (m.tipo === "debito_cuenta" || m.medio === "cuenta") {
      if (m.moneda === "USD") usd -= Number(m.monto) || 0;
      else crc -= Number(m.monto) || 0;
    } else if (m.tipo === "traslado") {
      if (m.origenMoneda === "CRC" && m.destinoMoneda === "USD") {
        crc -= Number(m.montoOrigen) || 0;
        usd += Number(m.montoDestino) || 0;
      } else if (m.origenMoneda === "USD" && m.destinoMoneda === "CRC") {
        usd -= Number(m.montoOrigen) || 0;
        crc += Number(m.montoDestino) || 0;
      }
    }
  });

  return { crc, usd, fechaBase, horaBase };
}

/**
 * Calcula el saldo aislado de la bóveda MultiMoney ("No tocar", en CRC y USD).
 * Nunca se mezcla con la liquidez operativa de BAC.
 */
export function calcularSaldoMultiMoney(config, todosMovimientos) {
  const mm = config.multimoney || {};
  const fechaBase = mm.fechaActualizacion || "1970-01-01";
  const horaBase = mm.horaActualizacion || "00:00";
  let crc = Number(mm.saldoBaseCRC) || 0;
  let usd = Number(mm.saldoBaseUSD) || 0;

  todosMovimientos.forEach((m) => {
    if (m.reversado || m.tipo !== "traslado_multimoney") return;
    if (!esPosteriorAMarcaTiempo(m.fecha, m.hora, fechaBase, horaBase)) return;
    const factor = m.direccionMM === "desde_mm" ? -1 : 1;
    if (m.moneda === "USD") usd += factor * (Number(m.monto) || 0);
    else crc += factor * (Number(m.monto) || 0);
  });

  return { crc, usd, fechaBase, horaBase };
}

/**
 * Devuelve las fechas exactas de pago de salario en un mes dado (15 y último día -> hábil anterior)
 */
export function fechasSalarioEnMes(anio, mes1a12) {
  const ym = `${anio}-${String(mes1a12).padStart(2, "0")}`;
  const q1 = toISO(anteriorDiaHabil(`${ym}-15`));
  const ultimoDia = diasEnMes(anio, mes1a12);
  const q2 = toISO(anteriorDiaHabil(`${ym}-${String(ultimoDia).padStart(2, "0")}`));
  return [q1, q2];
}

export function obtenerFechaCorteSimulacion(config, hoy) {
  const fechaSaldo = config.cuenta?.fechaActualizacion || hoy;
  if (fechaSaldo < hoy) {
    // El saldo guardado es anterior a hoy: todo lo programado después de esa fecha (incluido hoy) sigue pendiente de reflejarse
    return fechaSaldo;
  }
  if (fechaSaldo === hoy && config.cuenta?.incluyeEventosDeFecha === false) {
    return sumarDias(hoy, -1);
  }
  return hoy;
}

export function detectarIngresosPorAcreditar(config, fechaDesdeExclusiva, hoy) {
  const pendientes = [];
  if (fechaDesdeExclusiva >= hoy) return pendientes;

  const cursor = parseISO(sumarDias(fechaDesdeExclusiva, 1));
  const fin = parseISO(hoy);
  const cacheSal = {};

  while (cursor <= fin) {
    const iso = toISO(cursor);
    const anio = cursor.getFullYear();
    const mes = cursor.getMonth() + 1;
    const dia = cursor.getDate();
    const ym = `${anio}-${String(mes).padStart(2, "0")}`;

    if (!cacheSal[ym]) cacheSal[ym] = fechasSalarioEnMes(anio, mes);

    cacheSal[ym].forEach((fSal, idx) => {
      const clave = `${ym}-Q${idx + 1}`;
      const neto = Number(config.ingresos?.salario?.netoQuincenal) || 0;
      if (fSal === iso && neto > 0 && !config.ingresos?.salario?.acreditados?.[clave]) {
        pendientes.push({
          tipo: "salario",
          clave,
          etiqueta: `${config.ingresos?.salario?.nombre || "Salario"} (Q${idx + 1})`,
          fecha: iso,
          monto: neto
        });
      }
    });

    const ag = config.ingresos?.aguinaldo;
    if (
      ag?.activo &&
      mes === Number(ag.mes) &&
      dia === Number(ag.dia) &&
      !ag.recibidoPorAnio?.[String(anio)] &&
      Number(ag.monto) > 0
    ) {
      pendientes.push({
        tipo: "aguinaldo",
        clave: String(anio),
        etiqueta: "Aguinaldo",
        fecha: iso,
        monto: Number(ag.monto)
      });
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return pendientes;
}

export function calcularEstadoFijosMes(config, todosMovimientos, ym) {
  return (config.gastosFijos || []).map((f) => {
    const totalCobros = Math.max(1, (f.dias || [15]).length);
    const montoUnitario =
      Number(f.montoPorCobro || (Number(f.monto) || 0) / totalCobros) || 0;
    const movsPagados = (todosMovimientos || []).filter(
      (m) => !m.reversado && ymDeFecha(m.fecha) === ym && m.fijoPagadoId === f.id
    );
    const pagosEnSaldoPrevio = Number(f.pagadosEnSaldoPorMes?.[ym]) || 0;
    const cobrosCubiertos = Math.min(
      totalCobros,
      movsPagados.length + pagosEnSaldoPrevio
    );
    const cobrosPendientes = Math.max(0, totalCobros - cobrosCubiertos);
    const conciliadosSinpe = movsPagados.filter(
      (m) => m.esSinpe || m.conciliadoAutomatico
    ).length;

    return {
      ...f,
      totalCobros,
      montoUnitario,
      cobrosCubiertos,
      cobrosPendientes,
      conciliadosSinpe,
      movsPagados
    };
  });
}

/**
 * Calcula todo el panorama del mes actual + alertas + meta de tarjetas al día + dólares por comprar.
 */
export function calcularPanoramaActual(
  config,
  todosMovimientos,
  hoy = hoyISO(),
  modoPrediccion = "esperado"
) {
  const tcVenta = Number(config.tipoCambio?.venta) || 515;
  const ymHoy = ymDeFecha(hoy);
  const [anioHoy, mesHoy] = ymHoy.split("-").map(Number);
  const finDeMes = `${ymHoy}-${String(diasEnMes(anioHoy, mesHoy)).padStart(2, "0")}`;

  const tarjetas = (config.tarjetas || [])
    .filter((t) => t.uso !== "negocio")
    .map((t) => calcularTarjeta(t, config, todosMovimientos, hoy));

  const saldoActual = calcularSaldoActualCuenta(config, todosMovimientos);
  const multimoneyActual = calcularSaldoMultiMoney(config, todosMovimientos);
  const fijosEstadoMes = calcularEstadoFijosMes(config, todosMovimientos, ymHoy);
  const fechaInicioSim = obtenerFechaCorteSimulacion(config, hoy);
  const ingresosPorAcreditar = detectarIngresosPorAcreditar(config, fechaInicioSim, hoy);

  // Simular desde la fecha del último saldo registrado hasta fin de mes
  const simMes = simularPeriodo({
    config,
    tarjetasCalculadas: tarjetas,
    todosMovimientos,
    saldoInicialCRC: saldoActual.crc,
    saldoInicialUSD: saldoActual.usd,
    fechaDesdeExclusiva: fechaInicioSim,
    fechaHastaInclusiva: finDeMes,
    tcVenta,
    gastoVariableMensualExtraCRC: 0
  });

  // Compromisos de tarjetas del ciclo actual que vencen los primeros días del mes siguiente (ej. 4 ene DAVIbank)
  let pagosCorteActualMesSiguienteCRC = 0;
  let pagosCorteActualMesSiguienteUSD = 0;
  tarjetas.forEach((t) => {
    if (t.fechaPagoAbierto > finDeMes) {
      pagosCorteActualMesSiguienteCRC += t.estimadoAbiertoCRC;
      pagosCorteActualMesSiguienteUSD += t.estimadoAbiertoUSD;
    }
  });

  // Dólares totales requeridos para cubrir este mes + cortes actuales de tarjetas
  const totalPagosCicloUSD =
    simMes.totalSalidasUSD + pagosCorteActualMesSiguienteUSD;
  const dolaresPorComprar = Math.max(0, totalPagosCicloUSD - saldoActual.usd);
  const costoDolaresEnCRC = dolaresPorComprar * tcVenta;

  // Saldo libre real después de dejar cubiertas TODAS las tarjetas del corte actual (incluyendo pago día 4)
  const usdRestanteFinMes = simMes.saldoFinalUSD;
  const faltanteUSDMesSiguiente = Math.max(0, pagosCorteActualMesSiguienteUSD - usdRestanteFinMes);
  const saldoLibreTrasCortesActualesCRC =
    simMes.saldoFinalCRC -
    pagosCorteActualMesSiguienteCRC -
    faltanteUSDMesSiguiente * tcVenta;

  // Predicción dinámica IA (entrenada con histórico 2025–2026) de lo que falta gastar este mes
  const prediccionMes = predecirRestoDelMes({
    todosMovimientos,
    hoy,
    modo: modoPrediccion,
    saldoLibreActualCRC: saldoLibreTrasCortesActualesCRC
  });

  // Meta principal de Verny: cubrir el 100% de lo acumulado hoy en tarjetas con efectivo actual sin esperar salario
  const deudaAcumuladaHoyCRC = tarjetas.reduce(
    (acc, t) => acc + t.gastadoAbiertoCRC + (t.pagadoCerrado ? 0 : t.cerradoCRC),
    0
  );
  const deudaAcumuladaHoyUSD = tarjetas.reduce(
    (acc, t) => acc + t.gastadoAbiertoUSD + (t.pagadoCerrado ? 0 : t.cerradoUSD),
    0
  );
  const faltanteUSDHoy = Math.max(0, deudaAcumuladaHoyUSD - saldoActual.usd);
  const deudaTotalEnCRC = deudaAcumuladaHoyCRC + faltanteUSDHoy * tcVenta;
  const coberturaTarjetasPct =
    deudaTotalEnCRC <= 0
      ? 100
      : Math.min(100, Math.max(0, (saldoActual.crc / deudaTotalEnCRC) * 100));
  const brechaParaEstarAlDiaCRC = Math.max(0, deudaTotalEnCRC - saldoActual.crc);

  // Presupuesto por categoría del mes actual
  const categoriasEstado = calcularEstadoCategorias(config, todosMovimientos, ymHoy, hoy);

  // Alertas activas (las 8 del prompt)
  const alertas = generarAlertas({
    config,
    tarjetas,
    saldoActual,
    simMes,
    saldoLibreTrasCortesActualesCRC,
    categoriasEstado,
    todosMovimientos,
    hoy
  });

  return {
    hoy,
    ymHoy,
    finDeMes,
    tcVenta,
    saldoActual,
    multimoneyActual,
    fijosEstadoMes,
    ingresosPorAcreditar,
    tarjetas,
    simMes,
    pagosCorteActualMesSiguienteCRC,
    pagosCorteActualMesSiguienteUSD,
    totalPagosCicloUSD,
    dolaresPorComprar,
    costoDolaresEnCRC,
    saldoLibreTrasCortesActualesCRC,
    prediccionMes,
    deudaAcumuladaHoyCRC,
    deudaAcumuladaHoyUSD,
    deudaTotalEnCRC,
    coberturaTarjetasPct,
    brechaParaEstarAlDiaCRC,
    categoriasEstado,
    alertas
  };
}

/**
 * Simulador cronológico día a día entre (fechaDesdeExclusiva, fechaHastaInclusiva].
 * Calcula ingresos, pagos de tarjetas en su fecha hábil exacta, fijos de cuenta,
 * metas de ahorro (detectando si alguna falla por fondos insuficientes) y compra automática de USD faltantes.
 */
export function simularPeriodo({
  config,
  tarjetasCalculadas,
  todosMovimientos = [],
  saldoInicialCRC,
  saldoInicialUSD,
  fechaDesdeExclusiva,
  fechaHastaInclusiva,
  tcVenta,
  gastoVariableMensualExtraCRC = 0,
  modoEscenarioFuturo = "manual"
}) {
  let crc = saldoInicialCRC;
  let usd = saldoInicialUSD;

  // Pre-calcular fechas exactas de cobros fijos pendientes en el mes inicial vs meses futuros
  const ymInicioSim = ymDeFecha(fechaDesdeExclusiva);
  const [anioIni, mesIni] = ymInicioSim.split("-").map(Number);
  const uDiaIni = diasEnMes(anioIni, mesIni);
  const fijosMesInicial = calcularEstadoFijosMes(config, todosMovimientos, ymInicioSim);
  const fijosPendientesMesInicialPorFecha = {};

  fijosMesInicial.forEach((f) => {
    if (f.medio !== "cuenta" || f.cobrosPendientes <= 0) return;
    const fechasFuturas = (f.dias || [15])
      .map((d) => `${ymInicioSim}-${String(Math.min(Number(d), uDiaIni)).padStart(2, "0")}`)
      .filter((isoF) => isoF > fechaDesdeExclusiva && isoF <= fechaHastaInclusiva)
      .sort();

    // Tomar las últimas N fechas programadas que aún quedan en el mes
    const seleccionadas = fechasFuturas.slice(
      Math.max(0, fechasFuturas.length - f.cobrosPendientes)
    );
    // Si ya pasaron las fechas teóricas pero el usuario aún NO lo ha marcado pagado, reservarlo mañana
    const faltantesSinFecha = f.cobrosPendientes - seleccionadas.length;
    const fechaInmediata = sumarDias(fechaDesdeExclusiva, 1);
    if (faltantesSinFecha > 0 && fechaInmediata <= fechaHastaInclusiva && ymDeFecha(fechaInmediata) === ymInicioSim) {
      for (let k = 0; k < faltantesSinFecha; k++) {
        seleccionadas.unshift(fechaInmediata);
      }
    }

    seleccionadas.forEach((isoCobro) => {
      if (!fijosPendientesMesInicialPorFecha[isoCobro]) {
        fijosPendientesMesInicialPorFecha[isoCobro] = [];
      }
      fijosPendientesMesInicialPorFecha[isoCobro].push({
        nombre: f.nombre,
        monto: f.montoUnitario,
        moneda: f.moneda
      });
    });
  });

  const fechaBaseSaldo = config.cuenta?.fechaActualizacion || "1970-01-01";
  const horaBaseSaldo = config.cuenta?.horaActualizacion || "";
  const creditoMetaPagada = {};
  (todosMovimientos || []).forEach((m) => {
    if (m.reversado || !esPosteriorAMarcaTiempo(m.fecha, m.hora, fechaBaseSaldo, horaBaseSaldo)) {
      return;
    }
    const ymM = ymDeFecha(m.fecha);
    if (m.tipo === "traslado_multimoney" && m.direccionMM !== "desde_mm" && m.aplicaAMetaId) {
      const k = `${ymM}_${m.aplicaAMetaId}`;
      creditoMetaPagada[k] = (creditoMetaPagada[k] || 0) + (Number(m.monto) || 0);
    }
  });

  let totalIngresosCRC = 0;
  let totalPagosTarjetasCRC = 0;
  let totalPagosTarjetasUSD = 0;
  let totalFijosCuentaCRC = 0;
  let totalFijosCuentaUSD = 0;
  let totalMetasCRC = 0;
  let totalSalidasUSD = 0;
  let saldoMinimoCRC = crc;
  let fechaSaldoMinimo = fechaDesdeExclusiva;

  const eventos = [];
  const metasFallidas = [];

  // Pre-calcular mapa de pagos de tarjetas que caen en el rango
  const pagosPorFecha = {};
  const agregarPago = (fecha, concepto, mCRC, mUSD, esEstimadoFuturo = false) => {
    if (fecha <= fechaDesdeExclusiva || fecha > fechaHastaInclusiva) return;
    if (mCRC <= 0 && mUSD <= 0) return;
    if (!pagosPorFecha[fecha]) pagosPorFecha[fecha] = [];
    pagosPorFecha[fecha].push({ concepto, crc: mCRC, usd: mUSD, esEstimadoFuturo });
  };

  // 1) Cortes cerrados pendientes y cortes abiertos actuales conocidos
  (tarjetasCalculadas || []).forEach((t) => {
    if (!t.pagadoCerrado && (t.cerradoCRC > 0 || t.cerradoUSD > 0)) {
      agregarPago(
        t.fechaPagoCerrado,
        `Pago corte cerrado ${t.banco} ••${t.ultimos4}`,
        t.cerradoCRC,
        t.cerradoUSD
      );
    }
    agregarPago(
      t.fechaPagoAbierto,
      `Pago estimado ${t.banco} ••${t.ultimos4}`,
      t.estimadoAbiertoCRC,
      t.estimadoAbiertoUSD
    );

    // 2) Para meses futuros más allá del corte abierto actual: cuotas Tasa 0 + fijos en TC + variable estimado
    let ymCursor = sumarMesesYM(t.ymCorteAbierto, 1);
    for (let i = 0; i < 8; i++) {
      const fPago = calcularFechaPagoTarjeta(ymCursor, t);
      if (fPago > fechaHastaInclusiva) break;
      const t0 = cuotasTasa0EnCorte(config.tasaCero || [], t.ultimos4, ymCursor);
      const fijosTC = (config.gastosFijos || [])
        .filter((f) => f.medio === "tc" && f.ultimos4 === t.ultimos4)
        .reduce(
          (acc, f) => {
            if (f.moneda === "USD") acc.usd += Number(f.monto) || 0;
            else acc.crc += Number(f.monto) || 0;
            return acc;
          },
          { crc: 0, usd: 0 }
        );
      // Repartir gasto variable futuro (estacional entrenado o supuesto manual) en la tarjeta principal
      const montoVarMes =
        modoEscenarioFuturo && modoEscenarioFuturo !== "manual"
          ? predecirGastoVariableMesCompleto(
              ymCursor,
              modoEscenarioFuturo,
              todosMovimientos,
              ymDeFecha(fechaDesdeExclusiva)
            )
          : Number(gastoVariableMensualExtraCRC) || 0;
      const extraVar = t.ultimos4 === "6461" ? montoVarMes : 0;
      agregarPago(
        fPago,
        `Pago proyectado ${t.banco} ••${t.ultimos4} (${ymCursor})`,
        t0.crc + fijosTC.crc + extraVar,
        t0.usd + fijosTC.usd,
        true
      );
      ymCursor = sumarMesesYM(ymCursor, 1);
    }
  });

  // Recorrer día por día
  const cursor = parseISO(sumarDias(fechaDesdeExclusiva, 1));
  const fin = parseISO(fechaHastaInclusiva);
  const cacheSalariosMes = {};

  while (cursor <= fin) {
    const iso = toISO(cursor);
    const anio = cursor.getFullYear();
    const mes = cursor.getMonth() + 1;
    const dia = cursor.getDate();
    const ym = `${anio}-${String(mes).padStart(2, "0")}`;
    const uDiaMes = diasEnMes(anio, mes);

    if (!cacheSalariosMes[ym]) {
      cacheSalariosMes[ym] = fechasSalarioEnMes(anio, mes);
    }

    // A) INGRESOS DEL DÍA
    // 1. Quincenas de salario (15 y último día hábil anterior)
    cacheSalariosMes[ym].forEach((fSal, idx) => {
      const claveSal = `${ym}-Q${idx + 1}`;
      if (fSal === iso && !config.ingresos?.salario?.acreditados?.[claveSal]) {
        const neto = Number(config.ingresos?.salario?.netoQuincenal) || 0;
        crc += neto;
        totalIngresosCRC += neto;
        eventos.push({
          fecha: iso,
          tipo: "ingreso",
          concepto: `${config.ingresos?.salario?.nombre || "Salario"} (Q${idx + 1})`,
          crc: neto,
          usd: 0,
          saldoCRC: crc
        });
      }
    });

    // 2. Aguinaldo (8 de diciembre)
    const ag = config.ingresos?.aguinaldo;
    if (ag?.activo && mes === Number(ag.mes) && dia === Number(ag.dia)) {
      if (!ag.recibidoPorAnio?.[String(anio)]) {
        const montoAg = Number(ag.monto) || 0;
        crc += montoAg;
        totalIngresosCRC += montoAg;
        eventos.push({
          fecha: iso,
          tipo: "ingreso",
          concepto: "Aguinaldo",
          crc: montoAg,
          usd: 0,
          saldoCRC: crc
        });
      }
    }

    // 3. Ingresos variables (Personal Trainer)
    const varCfg = config.ingresos?.variables;
    if (varCfg) {
      const regMes = varCfg.registrosMensuales?.[ym];
      const diaVar = Number(varCfg.diaEstimado) || 5;
      if (regMes) {
        if (!regMes.incluidoEnSaldoCuenta && regMes.fecha === iso && Number(regMes.monto) > 0) {
          crc += Number(regMes.monto);
          totalIngresosCRC += Number(regMes.monto);
          eventos.push({
            fecha: iso,
            tipo: "ingreso",
            concepto: varCfg.nombre || "Ingreso variable",
            crc: Number(regMes.monto),
            usd: 0,
            saldoCRC: crc
          });
        }
      } else if (ym > ymDeFecha(fechaDesdeExclusiva) && dia === diaVar) {
        // En meses futuros proyecta el monto sugerido
        const mSug = Number(varCfg.montoSugerido) || 0;
        if (mSug > 0) {
          crc += mSug;
          totalIngresosCRC += mSug;
          eventos.push({
            fecha: iso,
            tipo: "ingreso",
            concepto: `${varCfg.nombre || "Variable"} (proyectado)`,
            crc: mSug,
            usd: 0,
            saldoCRC: crc
          });
        }
      }
    }

    // B) GASTOS FIJOS QUE SALEN DE CUENTA
    const fijosDelDia =
      ym === ymInicioSim
        ? fijosPendientesMesInicialPorFecha[iso] || []
        : (config.gastosFijos || [])
            .filter(
              (f) =>
                f.medio === "cuenta" &&
                (f.dias || []).map((d) => Math.min(Number(d), uDiaMes)).includes(dia)
            )
            .map((f) => ({
              nombre: f.nombre,
              monto: Number(f.montoPorCobro || f.monto) || 0,
              moneda: f.moneda
            }));

    fijosDelDia.forEach((f) => {
      const cobro = f.monto;
      if (cobro <= 0.009) return;
      if (f.moneda === "USD") {
        totalFijosCuentaUSD += cobro;
        totalSalidasUSD += cobro;
        if (usd >= cobro) {
          usd -= cobro;
        } else {
          const faltan = cobro - usd;
          usd = 0;
          crc -= faltan * tcVenta;
        }
        eventos.push({
          fecha: iso,
          tipo: "fijo",
          concepto: f.nombre,
          crc: 0,
          usd: -cobro,
          saldoCRC: crc
        });
      } else {
        crc -= cobro;
        totalFijosCuentaCRC += cobro;
        eventos.push({
          fecha: iso,
          tipo: "fijo",
          concepto: f.nombre,
          crc: -cobro,
          usd: 0,
          saldoCRC: crc
        });
      }
    });

    // C) PAGOS DE TARJETAS DE CRÉDITO EN SU FECHA HÁBIL
    (pagosPorFecha[iso] || []).forEach((p) => {
      totalPagosTarjetasCRC += p.crc;
      totalPagosTarjetasUSD += p.usd;
      totalSalidasUSD += p.usd;

      crc -= p.crc;
      if (p.usd > 0) {
        if (usd >= p.usd) {
          usd -= p.usd;
        } else {
          const faltanUSD = p.usd - usd;
          usd = 0;
          crc -= faltanUSD * tcVenta;
        }
      }
      eventos.push({
        fecha: iso,
        tipo: "tarjeta",
        concepto: p.concepto,
        crc: -p.crc,
        usd: -p.usd,
        saldoCRC: crc
      });
    });

    // D) METAS DE AHORRO (avisar si falla por fondos insuficientes)
    (config.metas || []).forEach((meta) => {
      if (!meta.saleDeCuenta) return;
      // Si la meta es quincenal (15 y 30), alineamos con los días reales de quincena o los días indicados
      const diasMeta = (meta.dias || [15]).map((d) => {
        const num = Number(d);
        if (num === 15) return parseISO(cacheSalariosMes[ym][0]).getDate();
        if (num >= 30) return parseISO(cacheSalariosMes[ym][1]).getDate();
        return Math.min(num, uDiaMes);
      });
      if (diasMeta.includes(dia)) {
        const cuotaBase = Number(meta.cuotaPorEvento || meta.cuotaMensual) || 0;
        const kMeta = `${ym}_${meta.id}`;
        const yaAhorrado = Math.min(cuotaBase, creditoMetaPagada[kMeta] || 0);
        creditoMetaPagada[kMeta] = Math.max(0, (creditoMetaPagada[kMeta] || 0) - yaAhorrado);
        const cuota = cuotaBase - yaAhorrado;
        if (cuota <= 0.009) return;
        if (crc >= cuota) {
          crc -= cuota;
          totalMetasCRC += cuota;
          eventos.push({
            fecha: iso,
            tipo: "meta",
            concepto: meta.nombre,
            crc: -cuota,
            usd: 0,
            saldoCRC: crc
          });
        } else {
          metasFallidas.push({
            fecha: iso,
            nombre: meta.nombre,
            cuota,
            saldoDisponible: crc
          });
          eventos.push({
            fecha: iso,
            tipo: "meta_fallida",
            concepto: `Meta sin fondos: ${meta.nombre}`,
            crc: 0,
            usd: 0,
            saldoCRC: crc
          });
        }
      }
    });

    if (crc < saldoMinimoCRC) {
      saldoMinimoCRC = crc;
      fechaSaldoMinimo = iso;
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    saldoFinalCRC: crc,
    saldoFinalUSD: usd,
    totalIngresosCRC,
    totalPagosTarjetasCRC,
    totalPagosTarjetasUSD,
    totalFijosCuentaCRC,
    totalFijosCuentaUSD,
    totalMetasCRC,
    totalSalidasUSD,
    saldoMinimoCRC,
    fechaSaldoMinimo,
    metasFallidas,
    eventos
  };
}

/**
 * Pestaña 2 — FUTURO:
 * Calcula el saldo del PENÚLTIMO día de cada mes en los próximos N meses (después de pagar tarjetas
 * del mes, y mostrando también cuánto queda tras el pago del día 4 del mes siguiente).
 */
export function calcularFuturoPenultimoDia(
  config,
  todosMovimientos,
  meses = 6,
  gastoVariableTarjetasMensualCRC = 775043,
  hoy = hoyISO(),
  modoEscenarioFuturo = "esperado"
) {
  const tcVenta = Number(config.tipoCambio?.venta) || 515;
  const tarjetas = (config.tarjetas || [])
    .filter((t) => t.uso !== "negocio")
    .map((t) => calcularTarjeta(t, config, todosMovimientos, hoy));
  const saldoHoy = calcularSaldoActualCuenta(config, todosMovimientos);

  const resultados = [];
  let ymCursor = ymDeFecha(hoy);
  let crcCarry = saldoHoy.crc;
  let usdCarry = saldoHoy.usd;
  let fechaCursor = obtenerFechaCorteSimulacion(config, hoy);

  for (let i = 0; i < meses; i++) {
    const [anio, mes] = ymCursor.split("-").map(Number);
    const penultimoDia = Math.max(1, diasEnMes(anio, mes) - 1);
    const fechaPenultimo = `${ymCursor}-${String(penultimoDia).padStart(2, "0")}`;

    let saldoPenultimoCRC = crcCarry;
    let saldoPenultimoUSD = usdCarry;
    let resumenMes = null;

    if (fechaPenultimo > fechaCursor) {
      resumenMes = simularPeriodo({
        config,
        tarjetasCalculadas: tarjetas,
        todosMovimientos,
        saldoInicialCRC: crcCarry,
        saldoInicialUSD: usdCarry,
        fechaDesdeExclusiva: fechaCursor,
        fechaHastaInclusiva: fechaPenultimo,
        tcVenta,
        gastoVariableMensualExtraCRC: gastoVariableTarjetasMensualCRC,
        modoEscenarioFuturo
      });
      saldoPenultimoCRC = resumenMes.saldoFinalCRC;
      saldoPenultimoUSD = resumenMes.saldoFinalUSD;
      crcCarry = saldoPenultimoCRC;
      usdCarry = saldoPenultimoUSD;
      fechaCursor = fechaPenultimo;
    }

    // Avanzar el último día del mes para dejar listo el arranque del mes siguiente
    const fechaUltimo = `${ymCursor}-${String(diasEnMes(anio, mes)).padStart(2, "0")}`;
    let saldoCierreUltimoDiaCRC = saldoPenultimoCRC;
    if (fechaUltimo > fechaCursor) {
      const simUltimo = simularPeriodo({
        config,
        tarjetasCalculadas: tarjetas,
        todosMovimientos,
        saldoInicialCRC: crcCarry,
        saldoInicialUSD: usdCarry,
        fechaDesdeExclusiva: fechaCursor,
        fechaHastaInclusiva: fechaUltimo,
        tcVenta,
        gastoVariableMensualExtraCRC: gastoVariableTarjetasMensualCRC,
        modoEscenarioFuturo
      });
      crcCarry = simUltimo.saldoFinalCRC;
      usdCarry = simUltimo.saldoFinalUSD;
      saldoCierreUltimoDiaCRC = crcCarry;
      fechaCursor = fechaUltimo;
    }

    const colchon = Number(config.colchon?.montoCRC) || 975000;
    resultados.push({
      ym: ymCursor,
      etiquetaMes: fmtMesAnio(ymCursor),
      fechaPenultimo,
      saldoPenultimoCRC,
      saldoPenultimoUSD,
      saldoCierreUltimoDiaCRC,
      bajoColchon: saldoPenultimoCRC < colchon,
      ingresosMesCRC: resumenMes?.totalIngresosCRC || 0,
      tarjetasMesCRC: resumenMes?.totalPagosTarjetasCRC || 0,
      fijosMesCRC: resumenMes?.totalFijosCuentaCRC || 0,
      metasMesCRC: resumenMes?.totalMetasCRC || 0
    });

    ymCursor = sumarMesesYM(ymCursor, 1);
  }

  return resultados;
}

/**
 * Pestaña 4 — CATEGORÍAS:
 * Gasto del mes contra presupuesto (promedio últimos 3 meses o límite manual).
 * Colones y dólares separados, nunca sumados entre sí.
 */
export function calcularEstadoCategorias(config, todosMovimientos, ymSeleccionado, hoy = hoyISO()) {
  const categorias = config.categorias || [];
  const limites = config.limitesCategoria || {};

  // Avance porcentual del mes (para detectar categorías que van más rápido que el mes)
  const [anio, mes] = ymSeleccionado.split("-").map(Number);
  const totalDiasMes = diasEnMes(anio, mes);
  const ymActual = ymDeFecha(hoy);
  const avanceMesPct =
    ymSeleccionado < ymActual
      ? 100
      : ymSeleccionado > ymActual
        ? 0
        : (parseISO(hoy).getDate() / totalDiasMes) * 100;

  // Meses previos para promedio de 3 meses
  const mesesPrevios = [
    sumarMesesYM(ymSeleccionado, -1),
    sumarMesesYM(ymSeleccionado, -2),
    sumarMesesYM(ymSeleccionado, -3)
  ];

  // Gastos fijos que sí cuentan en el presupuesto
  const fijosPorCatCRC = {};
  const fijosPorCatUSD = {};
  (config.gastosFijos || []).forEach((f) => {
    if (f.cuentaEnPresupuesto === false) return;
    const cat = f.categoria || "Otros";
    if (f.moneda === "USD") fijosPorCatUSD[cat] = (fijosPorCatUSD[cat] || 0) + (Number(f.monto) || 0);
    else fijosPorCatCRC[cat] = (fijosPorCatCRC[cat] || 0) + (Number(f.monto) || 0);
  });

  return categorias.map((cat) => {
    let gastoMovsCRC = 0;
    let gastoMovsUSD = 0;
    let sumaPrev3CRC = 0;
    let mesesConDatos = 0;

    mesesPrevios.forEach((ymPrev) => {
      const movsPrev = todosMovimientos.filter(
        (m) =>
          ymDeFecha(m.fecha) === ymPrev &&
          m.categoria === cat &&
          !m.reversado &&
          m.tipo !== "traslado" &&
          m.tipo !== "traslado_multimoney" &&
          m.tipo !== "reverso_interes" &&
          !m.fijoPagadoId &&
          !m.tasa0Id
      );
      if (movsPrev.length > 0) {
        mesesConDatos++;
        movsPrev.forEach((m) => {
          if (m.moneda !== "USD") sumaPrev3CRC += Number(m.monto) || 0;
        });
      }
    });

    todosMovimientos.forEach((m) => {
      if (
        ymDeFecha(m.fecha) === ymSeleccionado &&
        m.categoria === cat &&
        !m.reversado &&
        m.tipo !== "traslado" &&
        m.tipo !== "traslado_multimoney" &&
        m.tipo !== "reverso_interes" &&
        !m.fijoPagadoId &&
        !m.tasa0Id
      ) {
        if (m.moneda === "USD") gastoMovsUSD += Number(m.monto) || 0;
        else gastoMovsCRC += Number(m.monto) || 0;
      }
    });

    const fijoCRC = fijosPorCatCRC[cat] || 0;
    const fijoUSD = fijosPorCatUSD[cat] || 0;
    const totalCRC = gastoMovsCRC + fijoCRC;
    const totalUSD = gastoMovsUSD + fijoUSD;

    const limiteManual = Number(limites[cat]) || 0;
    const baseEntrenadaCat =
      Number(MODELO_BASE_2025_2026.presupuestoVariableCategoriasCRC?.[cat]) || 0;
    const prom3mCRC =
      mesesConDatos > 0
        ? sumaPrev3CRC / mesesConDatos + fijoCRC
        : baseEntrenadaCat + fijoCRC;
    const presupuestoCRC = limiteManual > 0 ? limiteManual : prom3mCRC;
    const origenPresupuesto =
      limiteManual > 0
        ? "Límite propio"
        : mesesConDatos > 0
          ? "Promedio 3m"
          : baseEntrenadaCat > 0
            ? "Histórico 25–26"
            : "Fijos base";

    const pctUsado = presupuestoCRC > 0 ? (totalCRC / presupuestoCRC) * 100 : 0;
    // Va más rápido que el mes si el gasto variable ya superó el ritmo del mes por >=15 puntos
    const pctVariable =
      presupuestoCRC - fijoCRC > 0
        ? (gastoMovsCRC / (presupuestoCRC - fijoCRC)) * 100
        : 0;
    const masRapidoQueElMes =
      ymSeleccionado === ymActual &&
      presupuestoCRC - fijoCRC > 0 &&
      gastoMovsCRC > 0 &&
      pctVariable > avanceMesPct + 15;

    return {
      categoria: cat,
      gastoMovsCRC,
      gastoMovsUSD,
      fijoCRC,
      fijoUSD,
      totalCRC,
      totalUSD,
      limiteManual,
      prom3mCRC,
      presupuestoCRC,
      origenPresupuesto,
      pctUsado,
      avanceMesPct,
      masRapidoQueElMes
    };
  });
}

/**
 * Pestaña 6 — AÑO:
 * Resumen mes a mes de los 12 meses del año elegido.
 */
export function calcularResumenAnual(config, todosMovimientos, anio) {
  const meses = [];
  const salarioMensual = (Number(config.ingresos?.salario?.netoQuincenal) || 0) * 2;
  const fijosMensualesCRC = (config.gastosFijos || [])
    .filter((f) => f.moneda !== "USD")
    .reduce((s, f) => s + (Number(f.monto) || 0), 0);
  const fijosMensualesUSD = (config.gastosFijos || [])
    .filter((f) => f.moneda === "USD")
    .reduce((s, f) => s + (Number(f.monto) || 0), 0);
  const metasMensualesCRC = (config.metas || [])
    .filter((m) => m.saleDeCuenta)
    .reduce((s, m) => s + (Number(m.cuotaMensual) || 0), 0);

  for (let m = 1; m <= 12; m++) {
    const ym = `${anio}-${String(m).padStart(2, "0")}`;
    const regVar = config.ingresos?.variables?.registrosMensuales?.[ym];
    const varCRC = regVar
      ? Number(regVar.monto) || 0
      : Number(config.ingresos?.variables?.montoSugerido) || 0;
    const aguinaldoCRC =
      config.ingresos?.aguinaldo?.activo && m === Number(config.ingresos.aguinaldo.mes)
        ? Number(config.ingresos.aguinaldo.monto) || 0
        : 0;

    let comprasCRC = 0;
    let comprasUSD = 0;
    todosMovimientos.forEach((mov) => {
      if (
        ymDeFecha(mov.fecha) === ym &&
        !mov.reversado &&
        mov.tipo !== "traslado" &&
        mov.tipo !== "traslado_multimoney" &&
        mov.tipo !== "reverso_interes" &&
        !mov.fijoPagadoId &&
        !mov.tasa0Id
      ) {
        if (mov.moneda === "USD") comprasUSD += Number(mov.monto) || 0;
        else comprasCRC += Number(mov.monto) || 0;
      }
    });

    // En dic 2026 sumamos el acumulado base conocido de las tarjetas si el ledger aún está vacío
    if (ym === "2026-12" && comprasCRC === 0) {
      (config.tarjetas || []).forEach((t) => {
        if (t.uso !== "negocio") {
          comprasCRC += Number(t.saldoAbiertoBaseCRC) || 0;
          comprasUSD += Number(t.saldoAbiertoBaseUSD) || 0;
        }
      });
    }

    const ingresosCRC = salarioMensual + varCRC + aguinaldoCRC;
    const netoCRC = ingresosCRC - fijosMensualesCRC - comprasCRC - metasMensualesCRC;

    meses.push({
      mesNumero: m,
      ym,
      nombreMes: fmtMesAnio(ym).split(" ")[0],
      ingresosCRC,
      fijosCRC: fijosMensualesCRC,
      fijosUSD: fijosMensualesUSD,
      comprasCRC,
      comprasUSD,
      metasCRC: metasMensualesCRC,
      netoCRC
    });
  }

  return meses;
}

/**
 * Botón "¿Qué tarjeta uso?":
 * Recomienda cuál tarjeta personal usar hoy según días reales hasta la fecha de pago
 * y días que faltan para el corte.
 */
export function recomendarTarjetaHoy(tarjetasCalculadas) {
  const personales = (tarjetasCalculadas || []).filter((t) => t.uso !== "negocio");
  const ordenadas = [...personales].sort((a, b) => {
    if (b.diasFinanciamientoHoy !== a.diasFinanciamientoHoy) {
      return b.diasFinanciamientoHoy - a.diasFinanciamientoHoy;
    }
    if (b.diasParaCorte !== a.diasParaCorte) {
      return b.diasParaCorte - a.diasParaCorte;
    }
    return a.gastadoAbiertoCRC - b.gastadoAbiertoCRC;
  });
  return ordenadas;
}

/**
 * Las 8 Alertas requeridas por Monefy
 */
export function generarAlertas({
  config,
  tarjetas,
  saldoActual,
  simMes,
  saldoLibreTrasCortesActualesCRC,
  categoriasEstado,
  todosMovimientos,
  hoy
}) {
  const alertas = [];
  const ymHoy = ymDeFecha(hoy);

  // 1. El saldo tiene más de 3 días sin actualizar (considera tanto edición manual como acreditaciones de 1 toque)
  let ultimaFechaSaldo =
    config.cuenta?.ultimaConfirmacion || config.cuenta?.fechaActualizacion || hoy;
  Object.values(config.ingresos?.aguinaldo?.recibidoPorAnio || {}).forEach((r) => {
    if (r?.fecha && r.fecha > ultimaFechaSaldo) ultimaFechaSaldo = r.fecha;
  });
  Object.values(config.ingresos?.salario?.acreditados || {}).forEach((r) => {
    if (r?.fecha && r.fecha > ultimaFechaSaldo) ultimaFechaSaldo = r.fecha;
  });

  const diasSinSaldo = diferenciaDias(ultimaFechaSaldo, hoy);
  if (diasSinSaldo > 3) {
    alertas.push({
      id: "saldo-viejo",
      nivel: "warn",
      titulo: `Saldo con ${diasSinSaldo} días sin actualizar`,
      detalle: `Última actualización: ${fmtFechaCorta(ultimaFechaSaldo)}. Actualizalo en Cuentas para mantener la proyección exacta.`
    });
  }

  // 2. Se acerca el pago de una tarjeta (7 días o menos)
  tarjetas.forEach((t) => {
    const montoCRC = !t.pagadoCerrado ? t.cerradoCRC : t.estimadoAbiertoCRC;
    const montoUSD = !t.pagadoCerrado ? t.cerradoUSD : t.estimadoAbiertoUSD;
    if (t.diasParaPago >= 0 && t.diasParaPago <= 7 && (montoCRC > 0 || montoUSD > 0)) {
      alertas.push({
        id: `pago-cerca-${t.ultimos4}`,
        nivel: "danger",
        titulo: `Pago de ${t.banco} ••${t.ultimos4} en ${t.diasParaPago} día(s)`,
        detalle: `Vence el ${fmtFechaCorta(t.fechaProximoPago)}: ${fmtCRC(montoCRC)}${montoUSD > 0 ? ` + ${fmtUSD(montoUSD)}` : ""}.`
      });
    }
  });

  // 3. La proyección baja del colchón
  const colchon = Number(config.colchon?.montoCRC) || 975000;
  if (saldoLibreTrasCortesActualesCRC < colchon) {
    alertas.push({
      id: "bajo-colchon",
      nivel: "danger",
      titulo: "La proyección baja de tu colchón mínimo",
      detalle: `Después de cubrir tarjetas y fijos quedarías en ${fmtCRC(saldoLibreTrasCortesActualesCRC)} (debajo del colchón de ${fmtCRC(colchon)}).`
    });
  } else if (saldoActual.crc < colchon) {
    alertas.push({
      id: "colchon-transitorio",
      nivel: "info",
      titulo: "Saldo hoy debajo del colchón, pero se recupera este mes",
      detalle: `Hoy tenés ${fmtCRC(saldoActual.crc)} en BAC; con ingresos de este mes cerrás libre en ${fmtCRC(saldoLibreTrasCortesActualesCRC)} (arriba de tu meta de ${fmtCRC(colchon)}).`
    });
  }

  // 4. Un gasto inusual (3x lo normal en su categoría) o movimientos pendientes de revisión
  const promsCat = {};
  const conteosCat = {};
  todosMovimientos.forEach((m) => {
    if (
      m.reversado ||
      m.tipo === "traslado" ||
      m.tipo === "traslado_multimoney" ||
      m.tipo === "reverso_interes"
    ) {
      return;
    }
    const k = `${m.categoria}_${m.moneda}`;
    promsCat[k] = (promsCat[k] || 0) + (Number(m.monto) || 0);
    conteosCat[k] = (conteosCat[k] || 0) + 1;
  });

  const movsMes = todosMovimientos.filter((m) => ymDeFecha(m.fecha) === ymHoy && !m.reversado);
  movsMes.forEach((m) => {
    const k = `${m.categoria}_${m.moneda}`;
    const n = conteosCat[k] || 0;
    const prom = n >= 3 ? promsCat[k] / n : 0;
    if (prom > 0 && Number(m.monto) >= prom * 3) {
      alertas.push({
        id: `inusual-${m.id}`,
        nivel: "warn",
        titulo: `Gasto inusual en ${m.categoria}: ${m.comercio}`,
        detalle: `${m.moneda === "USD" ? fmtUSD(m.monto) : fmtCRC(m.monto)} supera 3 veces tu compra promedio en esa categoría.`
      });
    }
  });

  const porConfirmar = todosMovimientos.filter((m) => m.requiereRevision);
  if (porConfirmar.length > 0) {
    alertas.push({
      id: "por-confirmar",
      nivel: "warn",
      titulo: `${porConfirmar.length} movimiento(s) requieren tu confirmación`,
      detalle: "Revisalos en la pestaña Movimientos (monto grande o tarjeta por confirmar)."
    });
  }

  // 5. Una categoría va más rápido que el mes
  categoriasEstado
    .filter((c) => c.masRapidoQueElMes)
    .forEach((c) => {
      alertas.push({
        id: `ritmo-cat-${c.categoria}`,
        nivel: "warn",
        titulo: `${c.categoria} va más rápido que el mes`,
        detalle: `Lleva ${Math.round(c.pctUsado)}% del presupuesto cuando va el ${Math.round(c.avanceMesPct)}% del mes.`
      });
    });

  // 6. Resumen semanal desde el lunes
  const lunesISO = lunesDeEstaSemana(hoy);
  let semCRC = 0;
  let semUSD = 0;
  let semCant = 0;
  todosMovimientos.forEach((m) => {
    if (
      m.fecha >= lunesISO &&
      m.fecha <= hoy &&
      !m.reversado &&
      m.tipo !== "traslado" &&
      m.tipo !== "traslado_multimoney" &&
      m.tipo !== "reverso_interes"
    ) {
      semCant++;
      if (m.moneda === "USD") semUSD += Number(m.monto) || 0;
      else semCRC += Number(m.monto) || 0;
    }
  });
  alertas.push({
    id: "resumen-semanal",
    nivel: "neutral",
    titulo: `Resumen semanal (desde ${fmtFechaCorta(lunesISO)})`,
    detalle:
      semCant === 0
        ? "Sin movimientos nuevos en el ledger desde el lunes."
        : `${semCant} compra(s) registradas esta semana: ${fmtCRC(semCRC)}${semUSD > 0 ? ` y ${fmtUSD(semUSD)}` : ""}.`
  });

  // 7. Una cuota de meta que falló por fondos insuficientes
  (simMes.metasFallidas || []).forEach((mf, idx) => {
    alertas.push({
      id: `meta-fallida-${idx}`,
      nivel: "danger",
      titulo: `Cuota de meta sin fondos suficientes: ${mf.nombre}`,
      detalle: `El ${fmtFechaCorta(mf.fecha)} faltarían fondos para apartar ${fmtCRC(mf.cuota)} (disponible proyectado: ${fmtCRC(mf.saldoDisponible)}).`
    });
  });

  // 8. Ingresos variables del mes que no se han registrado
  const regVarMes = config.ingresos?.variables?.registrosMensuales?.[ymHoy];
  if (!regVarMes || !regVarMes.confirmado) {
    alertas.push({
      id: "ingreso-variable-pendiente",
      nivel: "warn",
      titulo: `Falta confirmar ingreso variable (${config.ingresos?.variables?.nombre || "Extra"}) de ${fmtMesAnio(ymHoy)}`,
      detalle: `Confirmá en Cuentas > Fijos y metas cuánto recibiste este mes (sugerido: ${fmtCRC(config.ingresos?.variables?.montoSugerido || 100000)}).`
    });
  }

  return alertas;
}
