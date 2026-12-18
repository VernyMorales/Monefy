/**
 * MONEFY — Vistas de las 10 pestañas (sin datos quemados; todo proviene de db.config y db.ledgers)
 */

import {
  calcularEstadoCategorias,
  calcularFuturoPenultimoDia,
  calcularResumenAnual
} from "./engine.js";
import {
  diasEnMes,
  esModoPrivado,
  fmtCRC,
  fmtFechaCorta,
  fmtMesAnio,
  fmtMonto,
  fmtUSD,
  parseISO,
  sumarMesesYM,
  ymDeFecha
} from "./format.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 1. RESUMEN
 */
export function renderResumen(p, config) {
  const colchon = Number(config.colchon?.montoCRC) || 975000;
  const libreBajoColchon = p.saldoLibreTrasCortesActualesCRC < colchon;

  const acreditacionesHTML = (p.ingresosPorAcreditar || [])
    .map(
      (ing) => `
      <div class="card" style="border-color: var(--accent); background: var(--accent-soft);">
        <div class="section-title" style="margin-bottom:4px;">
          <span>💰 ¿Ya cayó ${esc(ing.etiqueta)}?</span>
          <span class="badge badge-ok mono">${fmtFechaCorta(ing.fecha)}</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">
          Acreditalo con un toque a tu saldo BAC actual sin perder el rebajo de tus SINPEs ni duplicarlo en la proyección:
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button
            class="btn btn-primary btn-sm"
            data-action="acreditar-ingreso"
            data-tipo="${esc(ing.tipo)}"
            data-clave="${esc(ing.clave)}"
            data-etiqueta="${esc(ing.etiqueta)}"
            data-monto="${ing.monto}"
          >
            ✓ Acreditar +${fmtCRC(ing.monto)}
          </button>
          <button
            class="btn btn-sm"
            data-action="acreditar-ingreso-otro"
            data-tipo="${esc(ing.tipo)}"
            data-clave="${esc(ing.clave)}"
            data-etiqueta="${esc(ing.etiqueta)}"
            data-monto="${ing.monto}"
          >
            Otro monto
          </button>
        </div>
      </div>`
    )
    .join("");

  const usdBanner =
    p.dolaresPorComprar > 0.009
      ? `
      <div class="card" style="border-color: var(--blue); background: var(--blue-soft);">
        <div class="section-title" style="margin-bottom:4px;">
          <span>Dólares a comprar para cubrir el ciclo</span>
          <span class="badge badge-blue mono">TC venta ₡${esc(p.tcVenta.toFixed(2))}</span>
        </div>
        <div class="mono" style="font-size:20px; font-weight:800; color:var(--blue);">
          Comprar ${fmtUSD(p.dolaresPorComprar)} <span style="font-size:14px; font-weight:600;">(≈ ${fmtCRC(p.costoDolaresEnCRC)})</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-top:4px;">
          Compromisos en dólares (${fmtUSD(p.totalPagosCicloUSD)}) − tu saldo BAC USD (${fmtUSD(p.saldoActual.usd)}). Ya descontado de tu proyección en colones.
        </div>
      </div>`
      : "";

  const alertasHTML = (p.alertas || [])
    .map(
      (a) => `
      <div class="alert-item ${esc(a.nivel)}">
        <div class="alert-title">${esc(a.titulo)}</div>
        <div class="alert-detail">${esc(a.detalle)}</div>
      </div>`
    )
    .join("");

  const tarjetasMini = p.tarjetas
    .map(
      (t) => `
      <div class="stat-box" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <div>
          <div style="font-weight:700; font-size:13.5px;">${esc(t.banco)} <span class="mono">••${esc(t.ultimos4)}</span></div>
          <div class="stat-label">Corta en ${t.diasParaCorte}d · Pago ${fmtFechaCorta(t.fechaProximoPago)}</div>
        </div>
        <div style="text-align:right;">
          <div class="mono" style="font-weight:700;">${fmtCRC(t.estimadoAbiertoCRC)}</div>
          ${t.estimadoAbiertoUSD > 0 ? `<div class="mono" style="font-size:12px; color:var(--text-muted);">${fmtUSD(t.estimadoAbiertoUSD)}</div>` : ""}
        </div>
      </div>`
    )
    .join("");

  return `
    <div class="card hero-card">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span class="hero-label">Libre real tras pagar fijos, metas y los 3 cortes</span>
        <div style="display:flex; gap:6px;">
          <button class="btn btn-sm" data-action="toggle-privacidad" style="background:rgba(255,255,255,0.12); color:#fff; border:none;">
            ${esModoPrivado() ? "🙈 Mostrar" : "👁️ Ocultar"}
          </button>
          <button class="btn btn-sm" data-action="abrir-saldo" style="background:rgba(255,255,255,0.12); color:#fff; border:none;">
            Editar saldo
          </button>
        </div>
      </div>
      <div class="hero-amount ${libreBajoColchon ? "danger" : ""}">
        ${fmtCRC(p.saldoLibreTrasCortesActualesCRC)}
      </div>
      <div class="hero-sub">
        Cierre en cuenta al ${fmtFechaCorta(p.finDeMes)}: <strong class="mono">${fmtCRC(p.simMes.saldoFinalCRC)}</strong>
        ${p.pagosCorteActualMesSiguienteCRC > 0 || p.pagosCorteActualMesSiguienteUSD > 0 ? ` (apartando corte DAVIbank del 4 ene: <span class="mono">${fmtCRC(p.pagosCorteActualMesSiguienteCRC)}${p.pagosCorteActualMesSiguienteUSD > 0 ? ` + ${fmtUSD(p.pagosCorteActualMesSiguienteUSD)}` : ""}</span>)` : ""}
      </div>

      <div class="hero-grid">
        <div>
          <div class="hero-stat-label">Saldo BAC efectivo hoy</div>
          <div class="hero-stat-val">${fmtCRC(p.saldoActual.crc)} · ${fmtUSD(p.saldoActual.usd)}</div>
        </div>
        <div>
          <div class="hero-stat-label">Colchón objetivo (1 quincena)</div>
          <div class="hero-stat-val">${fmtCRC(colchon)}</div>
        </div>
      </div>
      <div style="margin-top:10px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.1); display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:12px; color:#94a3b8;">
        <span>🔒 MultiMoney (no tocar): <strong class="mono" style="color:#f8fafc;">${fmtCRC(p.multimoneyActual?.crc || 0)} · ${fmtUSD(p.multimoneyActual?.usd || 0)}</strong></span>
        <button class="btn btn-sm" data-action="abrir-multimoney" style="background:rgba(255,255,255,0.1); color:#fff; border:none; min-height:26px; padding:3px 8px;">Editar</button>
      </div>

      ${
        p.prediccionMes
          ? (() => {
              const pr = p.prediccionMes;
              const prBajoColchon = pr.libreDinamicoPredichoCRC < colchon;
              const pillStyle = (activo) =>
                `background:${activo ? "#38bdf8" : "rgba(255,255,255,0.1)"}; color:${activo ? "#0f172a" : "#cbd5e1"}; border:none; min-height:24px; padding:2px 8px; font-size:11px; font-weight:700; border-radius:999px; cursor:pointer;`;
              return `
              <div style="margin-top:12px; padding-top:12px; border-top:1px dashed rgba(255,255,255,0.18);">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                  <span class="hero-label" style="color:#7dd3fc;">🧠 Libre dinámico (hábitos 2025–2026)</span>
                  <div style="display:flex; gap:4px;">
                    <button data-action="cambiar-modo-pred" data-modo="austero" style="${pillStyle(pr.modo === "austero")}">Austero</button>
                    <button data-action="cambiar-modo-pred" data-modo="esperado" style="${pillStyle(pr.modo === "esperado")}">Típico</button>
                    <button data-action="cambiar-modo-pred" data-modo="pesado" style="${pillStyle(pr.modo === "pesado")}">Pesado</button>
                  </div>
                </div>
                <div class="mono" style="font-size:25px; font-weight:800; margin:4px 0 2px; color:${prBajoColchon ? "#fbbf24" : "#38bdf8"};">
                  ${fmtCRC(pr.libreDinamicoPredichoCRC)}
                </div>
                <div style="font-size:12px; color:#cbd5e1;">
                  Descuenta <strong class="mono">${fmtCRC(pr.gastoVariableRestanteCRC)}</strong> est. por gastar en los <strong>${pr.diasRestantesMes} días</strong> que faltan (${Math.round(pr.fraccionRestantePct)}% restante de ${fmtCRC(pr.gastoMesModeloCRC)} de este mes).
                </div>
              </div>`;
            })()
          : ""
      }
    </div>

    ${acreditacionesHTML}

    ${usdBanner}

    <div class="card">
      <div class="section-title">
        <span>Meta: Tarjetas 100% cubiertas con efectivo hoy</span>
        <span class="badge ${p.coberturaTarjetasPct >= 100 ? "badge-ok" : "badge-warn"} mono">${Math.round(p.coberturaTarjetasPct)}%</span>
      </div>
      <div style="font-size:13px; color:var(--text-muted);">
        Acumulado hoy en las 3 tarjetas: <strong class="mono" style="color:var(--text);">${fmtCRC(p.deudaAcumuladaHoyCRC)}</strong>
        ${p.deudaAcumuladaHoyUSD > 0 ? ` + <strong class="mono" style="color:var(--text);">${fmtUSD(p.deudaAcumuladaHoyUSD)}</strong>` : ""}
      </div>
      <div class="progress-track">
        <div class="progress-fill ${p.coberturaTarjetasPct >= 100 ? "" : "warn"}" style="width:${Math.min(100, p.coberturaTarjetasPct).toFixed(1)}%"></div>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-top:6px;">
        ${
          p.brechaParaEstarAlDiaCRC > 0
            ? `Hoy te faltan <strong class="mono">${fmtCRC(p.brechaParaEstarAlDiaCRC)}</strong> para no depender del próximo salario. Con el aguinaldo del 8 dic quedás 100% cubierto y con el colchón de ${fmtCRC(colchon)} completo.`
            : "¡Logrado! Tu efectivo actual en cuenta cubre el 100% de tus tarjetas abiertas sin esperar el próximo salario."
        }
      </div>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Alertas (${p.alertas.length})</span>
      </div>
      <div class="alert-list">${alertasHTML}</div>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Cómo voy en ${fmtMesAnio(p.ymHoy)}</span>
      </div>
      <div class="grid-2">
        <div class="stat-box">
          <div class="stat-label">+ Ingresos por entrar</div>
          <div class="stat-value" style="color:var(--accent);">${fmtCRC(p.simMes.totalIngresosCRC)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">− Fijos pendientes cuenta</div>
          <div class="stat-value">${fmtCRC(p.simMes.totalFijosCuentaCRC)}${p.simMes.totalFijosCuentaUSD > 0 ? ` · ${fmtUSD(p.simMes.totalFijosCuentaUSD)}` : ""}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">− Pagos tarjetas este mes</div>
          <div class="stat-value">${fmtCRC(p.simMes.totalPagosTarjetasCRC)}${p.simMes.totalPagosTarjetasUSD > 0 ? ` · ${fmtUSD(p.simMes.totalPagosTarjetasUSD)}` : ""}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">− Metas de ahorro mes</div>
          <div class="stat-value">${fmtCRC(p.simMes.totalMetasCRC)}</div>
        </div>
      </div>
      <div style="margin-top:12px; display:flex; flex-direction:column; gap:8px;">
        ${tarjetasMini}
      </div>
    </div>
  `;
}

/**
 * 2. FUTURO
 */
export function renderFuturo(
  p,
  config,
  todosMovimientos,
  gastoVarSupuesto,
  modoEscenarioFuturo = "esperado"
) {
  const proyeccion = calcularFuturoPenultimoDia(
    config,
    todosMovimientos,
    6,
    gastoVarSupuesto,
    p.hoy,
    modoEscenarioFuturo
  );
  const colchon = Number(config.colchon?.montoCRC) || 975000;

  const filasFuturo = proyeccion
    .map(
      (item) => `
      <tr>
        <td>
          <div style="font-weight:700;">${esc(item.etiquetaMes)}</div>
          <div style="font-size:11px; color:var(--text-muted);">Penúltimo: ${fmtFechaCorta(item.fechaPenultimo)}</div>
        </td>
        <td class="mono" style="font-weight:800; color:${item.bajoColchon ? "var(--danger)" : "var(--accent)"};">
          ${fmtCRC(item.saldoPenultimoCRC)}
        </td>
        <td class="mono">${fmtCRC(item.saldoCierreUltimoDiaCRC)}</td>
        <td>
          <span class="badge ${item.bajoColchon ? "badge-danger" : "badge-ok"}">
            ${item.bajoColchon ? "Bajo colchón" : "Sobre colchón"}
          </span>
        </td>
      </tr>`
    )
    .join("");

  const cronograma = (p.simMes.eventos || [])
    .map(
      (ev) => `
      <div class="mov-row" style="padding:9px 0;">
        <div class="mov-top">
          <div>
            <div style="font-weight:600; font-size:13.5px;">${esc(ev.concepto)}</div>
            <div class="mov-meta mono">${fmtFechaCorta(ev.fecha)} · Saldo cuenta: ${fmtCRC(ev.saldoCRC)}</div>
          </div>
          <div class="mov-amount" style="color:${ev.crc > 0 ? "var(--accent)" : ev.tipo === "meta_fallida" ? "var(--danger)" : "var(--text)"};">
            ${ev.crc !== 0 ? (ev.crc > 0 ? `+${fmtCRC(ev.crc)}` : fmtCRC(ev.crc)) : ""}
            ${ev.usd !== 0 ? fmtUSD(ev.usd) : ""}
          </div>
        </div>
      </div>`
    )
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Saldo al penúltimo día de cada mes</span>
        <span class="badge mono">Colchón ${fmtCRC(colchon)}</span>
      </div>
      <div class="form-row" style="margin-bottom:14px;">
        <label>Escenario de gasto variable mensual (entrenado con tus años 2025–2026):</label>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">
          <button type="button" class="btn btn-sm ${modoEscenarioFuturo === "austero" ? "btn-primary" : ""}" data-action="cambiar-modo-futuro" data-modo="austero">Austero (P25)</button>
          <button type="button" class="btn btn-sm ${modoEscenarioFuturo === "esperado" ? "btn-primary" : ""}" data-action="cambiar-modo-futuro" data-modo="esperado">Típico IA (Estacional)</button>
          <button type="button" class="btn btn-sm ${modoEscenarioFuturo === "pesado" ? "btn-primary" : ""}" data-action="cambiar-modo-futuro" data-modo="pesado">Pesado (P80)</button>
          <button type="button" class="btn btn-sm ${modoEscenarioFuturo === "manual" ? "btn-primary" : ""}" data-action="cambiar-modo-futuro" data-modo="manual">Manual</button>
        </div>
        ${
          modoEscenarioFuturo === "manual"
            ? `<div style="margin-top:8px;">
                <label>Monto manual mensual: <strong class="mono">${fmtCRC(gastoVarSupuesto)}</strong></label>
                <input type="range" min="0" max="1400000" step="25000" value="${gastoVarSupuesto}" data-action="cambiar-supuesto-futuro"/>
              </div>`
            : `<div style="font-size:12px; color:var(--text-muted); margin-top:6px;">
                Usa tu base histórica ponderada y ajusta automáticamente el índice estacional de cada mes (Ene–Dic).
              </div>`
        }
      </div>
      <div class="table-scroll">
        <table class="clean-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Penúltimo día</th>
              <th>Tras quincena fin</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>${filasFuturo}</tbody>
        </table>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-top:10px;">
        Nota: Como tu segunda quincena cae el último día hábil del mes, el penúltimo día muestra tu punto real antes de esa quincena (o con ella si el último día cae fin de semana).
      </div>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Flujo día a día restante de ${fmtMesAnio(p.ymHoy)}</span>
      </div>
      <div class="mov-list">
        ${cronograma || '<div class="stat-label">No quedan eventos programados este mes.</div>'}
      </div>
    </div>
  `;
}

/**
 * 3. CORTES
 */
export function renderCortes(p) {
  return p.tarjetas
    .map(
      (t) => `
      <div class="card">
        <div class="tc-header">
          <div class="tc-chip">
            <span class="tc-dot" style="background:${esc(t.color || "#10b981")}"></span>
            <span>${esc(t.banco)} <span class="mono">••${esc(t.ultimos4)}</span></span>
            <span class="badge">Personal · paga con ${esc(t.cuentaPago)}</span>
          </div>
          <button class="btn btn-sm" data-action="ajustar-tarjeta" data-ult4="${esc(t.ultimos4)}">
            Ajustar corte
          </button>
        </div>

        <div class="grid-2 grid-2-mobile-stack">
          <div class="stat-box">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="stat-label">Ciclo abierto (${fmtFechaCorta(t.fechaInicioAbierto)} → ${fmtFechaCorta(t.fechaFinAbierto)})</span>
              <span class="badge badge-blue mono">${t.diasParaCorte}d al corte</span>
            </div>
            <div class="stat-value" style="margin-top:6px;">
              ${fmtCRC(t.gastadoAbiertoCRC)}
              ${t.gastadoAbiertoUSD > 0 ? `<span style="color:var(--text-muted);"> · ${fmtUSD(t.gastadoAbiertoUSD)}</span>` : ""}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">
              Pago estimado (${fmtFechaCorta(t.fechaPagoAbierto)}): <strong class="mono" style="color:var(--text);">${fmtCRC(t.estimadoAbiertoCRC)}${t.estimadoAbiertoUSD > 0 ? ` + ${fmtUSD(t.estimadoAbiertoUSD)}` : ""}</strong>
            </div>
            ${
              t.tasa0AbiertoCRC > 0 || t.fijosPendCRC > 0 || t.promDiario28CRC > 0
                ? `<div style="font-size:11px; color:var(--text-muted); margin-top:3px;" class="mono">
                    Prom 28d: ${fmtCRC(t.promDiario28CRC)}/día · Tasa 0: ${fmtCRC(t.tasa0AbiertoCRC)} · Fijos pend: ${fmtCRC(t.fijosPendCRC)}
                  </div>`
                : ""
            }
          </div>

          <div class="stat-box">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="stat-label">Ciclo cerrado (${esc(t.ymCorteCerrado)})</span>
              ${
                t.pagadoCerrado
                  ? `<span class="badge badge-ok">Pagada (${fmtFechaCorta(t.ultimoPagoFecha)})</span>`
                  : `<span class="badge badge-danger">Vence ${fmtFechaCorta(t.fechaPagoCerrado)}</span>`
              }
            </div>
            <div class="stat-value" style="margin-top:6px;">
              ${t.pagadoCerrado ? "₡0 · US$ 0,00" : `${fmtCRC(t.cerradoCRC)} · ${fmtUSD(t.cerradoUSD)}`}
            </div>
            <div style="margin-top:8px; display:flex; gap:6px; flex-wrap:wrap;">
              ${
                t.pagadoCerrado
                  ? `<button class="btn btn-sm" data-action="desmarcar-pagada" data-ult4="${esc(t.ultimos4)}" data-ym="${esc(t.ymCorteCerrado)}">Reabrir ciclo cerrado</button>`
                  : `<button class="btn btn-sm btn-primary" data-action="marcar-pagada" data-ult4="${esc(t.ultimos4)}" data-ym="${esc(t.ymCorteCerrado)}">Marcar como pagada</button>`
              }
              <button class="btn btn-sm btn-blue" data-action="pagar-abierto-anticipado" data-ult4="${esc(t.ultimos4)}">
                Registrar abono/pago hoy
              </button>
            </div>
          </div>
        </div>
      </div>`
    )
    .join("");
}

/**
 * 8. TASA 0
 */
export function renderTasa0(config, hoy) {
  const planes = config.tasaCero || [];
  const ymHoy = ymDeFecha(hoy);

  const itemsHTML = planes
    .map((pl) => {
      const [y1, m1] = (pl.primerCorteYM || ymHoy).split("-").map(Number);
      const [y2, m2] = ymHoy.split("-").map(Number);
      const transcurridas = Math.max(0, (y2 - y1) * 12 + (m2 - m1));
      const total = Number(pl.numeroCuotas) || 1;
      const pendientes = Math.max(0, total - transcurridas);
      const valorCuota = (Number(pl.montoTotal) || 0) / total;
      const pct = Math.min(100, ((total - pendientes) / total) * 100);

      return `
        <div class="mov-row">
          <div class="mov-top">
            <div>
              <div class="mov-merchant">${esc(pl.comercio)}</div>
              <div class="mov-meta">
                Tarjeta <span class="mono">••${esc(pl.ultimos4)}</span> · 1ra cuota: <span class="mono">${esc(pl.primerCorteYM)}</span> · Faltan <strong>${pendientes}</strong> de ${total} cuotas
              </div>
            </div>
            <div class="mov-amount">
              <div>${fmtMonto(valorCuota, pl.moneda)}/mes</div>
              <div style="font-size:11px; color:var(--text-muted); font-weight:500;">Total ${fmtMonto(pl.montoTotal, pl.moneda)}</div>
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct.toFixed(1)}%"></div>
          </div>
          <div>
            <button class="btn btn-sm btn-danger" data-action="eliminar-tasa0" data-id="${esc(pl.id)}">Eliminar plan</button>
          </div>
        </div>`;
    })
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Cuotas a Tasa 0 activas (${planes.length})</span>
        <button class="btn btn-sm btn-primary" data-action="abrir-modal-tasa0">+ Nueva Tasa 0</button>
      </div>
      ${
        planes.length === 0
          ? `<div class="stat-label" style="padding:12px 0;">No tenés planes a Tasa 0 activos. Podés agregar uno acá o convertir cualquier movimiento de tarjeta desde la pestaña Movimientos.</div>`
          : `<div class="mov-list">${itemsHTML}</div>`
      }
    </div>
  `;
}

/**
 * 7. MOVIMIENTOS
 */
export function renderMovimientos(config, todosMovimientos, filtros) {
  const { q = "", tarjeta = "todas", categoria = "todas", ym = "todos" } = filtros;
  const qNorm = q.trim().toLowerCase();

  const pendientesRevision = todosMovimientos.filter((m) => m.requiereRevision);

  const filtrados = todosMovimientos.filter((m) => {
    if (m.tipo === "traslado" || m.tipo === "traslado_multimoney") return false;
    if (ym !== "todos" && ymDeFecha(m.fecha) !== ym) return false;
    if (tarjeta !== "todas" && m.ultimos4 !== tarjeta) return false;
    if (categoria !== "todas" && m.categoria !== categoria) return false;
    if (qNorm && !`${m.comercio} ${m.categoria} ${m.ultimos4}`.toLowerCase().includes(qNorm)) {
      return false;
    }
    return true;
  });

  const mesesDisponibles = Array.from(
    new Set(["2026-12", ...todosMovimientos.map((m) => ymDeFecha(m.fecha))])
  )
    .filter(Boolean)
    .sort()
    .reverse();

  const opcionesCat = (config.categorias || [])
    .map((c) => `<option value="${esc(c)}" ${categoria === c ? "selected" : ""}>${esc(c)}</option>`)
    .join("");

  const bandejaRevision =
    pendientesRevision.length > 0
      ? `
      <div class="card" style="border-color: var(--warn);">
        <div class="section-title">
          <span>Por confirmar (${pendientesRevision.length})</span>
          <span class="badge badge-warn">Requiere tu visto bueno</span>
        </div>
        <div class="mov-list">
          ${pendientesRevision
            .map(
              (m) => `
            <div class="mov-row">
              <div class="mov-top">
                <div>
                  <div class="mov-merchant">${esc(m.comercio)}</div>
                  <div class="mov-meta">${fmtFechaCorta(m.fecha)} ${esc(m.hora || "")} · ${esc(m.motivoRevision || "Confirmar datos")}</div>
                </div>
                <div class="mov-amount">${fmtMonto(m.monto, m.moneda)}</div>
              </div>
              <div class="mov-controls">
                <select data-action="asignar-tarjeta-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">
                  <option value="" ${!m.ultimos4 ? "selected" : ""}>¿Cuál tarjeta?</option>
                  ${(config.tarjetas || [])
                    .map(
                      (t) =>
                        `<option value="${esc(t.ultimos4)}" ${m.ultimos4 === t.ultimos4 ? "selected" : ""}>${esc(t.banco)} ••${esc(t.ultimos4)}</option>`
                    )
                    .join("")}
                  <option value="CUENTA-BAC" ${m.ultimos4 === "CUENTA-BAC" ? "selected" : ""}>SINPE / Cuenta BAC</option>
                </select>
                <select data-action="cambiar-cat-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">
                  ${(config.categorias || [])
                    .map(
                      (c) =>
                        `<option value="${esc(c)}" ${m.categoria === c ? "selected" : ""}>${esc(c)}</option>`
                    )
                    .join("")}
                </select>
                ${
                  m.ultimos4 === "CUENTA-BAC"
                    ? `<button class="btn btn-sm" data-action="asociar-fijo-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">Es pago de fijo</button>
                       <button class="btn btn-sm btn-blue" data-action="pasar-a-multimoney" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">Pasar a MultiMoney</button>`
                    : ""
                }
                <button class="btn btn-sm btn-primary" data-action="aprobar-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">Confirmar</button>
              </div>
            </div>`
            )
            .join("")}
        </div>
      </div>`
      : "";

  const fijosMap = Object.fromEntries((config.gastosFijos || []).map((f) => [f.id, f.nombre]));
  const listaHTML = filtrados
    .map(
      (m) => `
      <div class="mov-row" style="${m.reversado || m.tasa0Id ? "opacity:0.58;" : ""}">
        <div class="mov-top">
          <div>
            <div class="mov-merchant">
              ${esc(m.comercio)}
              ${m.esSinpe ? '<span class="badge badge-blue">SINPE</span>' : ""}
              ${m.fijoPagadoId ? `<span class="badge badge-ok">Fijo: ${esc(fijosMap[m.fijoPagadoId] || "Cubierto")}</span>` : ""}
              ${m.reversado ? '<span class="badge badge-danger">Reversado</span>' : ""}
              ${m.tasa0Id ? '<span class="badge badge-blue">Pasado a Tasa 0</span>' : ""}
            </div>
            <div class="mov-meta mono">
              ${fmtFechaCorta(m.fecha)} ${esc(m.hora || "")} · ${m.ultimos4 === "CUENTA-BAC" ? "SINPE / Cuenta BAC (rebajado)" : `••${esc(m.ultimos4 || "????")}`}
            </div>
          </div>
          <div class="mov-amount">${fmtMonto(m.monto, m.moneda)}</div>
        </div>
        <div class="mov-controls">
          <select data-action="cambiar-cat-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">
            ${(config.categorias || [])
              .map(
                (c) =>
                  `<option value="${esc(c)}" ${m.categoria === c ? "selected" : ""}>${esc(c)}</option>`
              )
              .join("")}
          </select>
          ${
            !m.tasa0Id && !m.reversado && m.ultimos4 !== "CUENTA-BAC"
              ? `<button class="btn btn-sm" data-action="convertir-tasa0" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">Pasar a Tasa 0</button>`
              : ""
          }
          ${
            !m.reversado && m.ultimos4 === "CUENTA-BAC"
              ? `<button class="btn btn-sm" data-action="asociar-fijo-mov" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">${m.fijoPagadoId ? "Quitar de fijo" : "Es pago de fijo"}</button>
                 <button class="btn btn-sm btn-blue" data-action="pasar-a-multimoney" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">Fue a MultiMoney</button>`
              : ""
          }
          <button class="btn btn-sm" data-action="toggle-reverso" data-id="${esc(m.id)}" data-fecha="${esc(m.fecha)}">
            ${m.reversado ? "Restaurar" : "Reversar"}
          </button>
        </div>
      </div>`
    )
    .join("");

  return `
    ${bandejaRevision}

    <div class="card">
      <div class="section-title">
        <span>Movimientos (${filtrados.length})</span>
        <button class="btn btn-sm btn-primary" data-action="abrir-modal-mov">+ Agregar</button>
      </div>

      <div class="filters-bar" style="margin-bottom:12px;">
        <input type="search" placeholder="Buscar comercio..." value="${esc(q)}" data-action="filtro-q"/>
        <select data-action="filtro-tarjeta">
          <option value="todas" ${tarjeta === "todas" ? "selected" : ""}>Todas las tarjetas</option>
          ${(config.tarjetas || [])
            .map(
              (t) =>
                `<option value="${esc(t.ultimos4)}" ${tarjeta === t.ultimos4 ? "selected" : ""}>${esc(t.banco)} ••${esc(t.ultimos4)}</option>`
            )
            .join("")}
          <option value="CUENTA-BAC" ${tarjeta === "CUENTA-BAC" ? "selected" : ""}>SINPE / Cuenta BAC</option>
        </select>
        <select data-action="filtro-cat">
          <option value="todas" ${categoria === "todas" ? "selected" : ""}>Todas las categorías</option>
          ${opcionesCat}
        </select>
        <select data-action="filtro-ym">
          <option value="todos" ${ym === "todos" ? "selected" : ""}>Todos los meses</option>
          ${mesesDisponibles
            .map((m) => `<option value="${esc(m)}" ${ym === m ? "selected" : ""}>${fmtMesAnio(m)}</option>`)
            .join("")}
        </select>
      </div>

      ${
        filtrados.length === 0
          ? `<div class="stat-label" style="padding:14px 0;">Aún no hay movimientos en este filtro. Tocá <strong>Actualizar</strong> arriba para traer los correos de Gmail o agregá uno manual.</div>`
          : `<div class="mov-list">${listaHTML}</div>`
      }
    </div>
  `;
}

/**
 * 4. CATEGORÍAS
 */
export function renderCategorias(config, todosMovimientos, ymSeleccionado, hoy) {
  const lista = calcularEstadoCategorias(config, todosMovimientos, ymSeleccionado, hoy);

  const filas = lista
    .map((c) => {
      const pctClamp = Math.min(100, Math.max(0, c.pctUsado));
      const colorClase = c.pctUsado > 100 ? "danger" : c.masRapidoQueElMes || c.pctUsado > 85 ? "warn" : "";
      return `
        <div class="mov-row">
          <div class="mov-top">
            <div>
              <div class="mov-merchant">
                ${esc(c.categoria)}
                ${c.masRapidoQueElMes ? '<span class="badge badge-warn">Más rápido que el mes</span>' : ""}
              </div>
              <div class="mov-meta">
                ${esc(c.origenPresupuesto)}: <span class="mono">${c.presupuestoCRC > 0 ? fmtCRC(c.presupuestoCRC) : "Sin base aún"}</span>
                ${c.fijoCRC > 0 ? ` (incluye fijos: <span class="mono">${fmtCRC(c.fijoCRC)}</span>)` : ""}
              </div>
            </div>
            <div class="mov-amount">
              <div>${fmtCRC(c.totalCRC)}</div>
              ${c.totalUSD > 0 ? `<div style="font-size:12px; color:var(--blue);">${fmtUSD(c.totalUSD)}</div>` : ""}
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${colorClase}" style="width:${pctClamp.toFixed(1)}%"></div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px;">
            <span class="stat-label mono">${c.presupuestoCRC > 0 ? `${Math.round(c.pctUsado)}% usado` : "Definí un límite mensual →"}</span>
            <button class="btn btn-sm" data-action="editar-limite-cat" data-cat="${esc(c.categoria)}" data-actual="${c.limiteManual}">
              Definir límite
            </button>
          </div>
        </div>`;
    })
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Presupuesto por categoría — ${fmtMesAnio(ymSeleccionado)}</span>
        <div style="display:flex; gap:4px; align-items:center;">
          <button class="btn btn-sm" data-action="abrir-gestor-categorias">⚙️ Editar</button>
          <button class="btn btn-sm" data-action="cambiar-mes-cat" data-ym="${sumarMesesYM(ymSeleccionado, -1)}">◀</button>
          <button class="btn btn-sm" data-action="cambiar-mes-cat" data-ym="${sumarMesesYM(ymSeleccionado, 1)}">▶</button>
        </div>
      </div>
      <div class="mov-list">${filas}</div>
    </div>
  `;
}

/**
 * 5. CALENDARIO
 */
export function renderCalendario(config, todosMovimientos, ymSeleccionado, diaSeleccionado, hoy) {
  const [anio, mes] = ymSeleccionado.split("-").map(Number);
  const totalDias = diasEnMes(anio, mes);
  const primerDia = new Date(anio, mes - 1, 1, 12, 0, 0);
  const offsetLunes = (primerDia.getDay() + 6) % 7; // 0 = lunes ... 6 = domingo

  const porDia = {};
  for (let d = 1; d <= totalDias; d++) {
    porDia[d] = { crc: 0, usd: 0, items: [] };
  }

  // Movimientos reales del mes
  todosMovimientos.forEach((m) => {
    if (
      ymDeFecha(m.fecha) === ymSeleccionado &&
      !m.reversado &&
      m.tipo !== "traslado" &&
      m.tipo !== "traslado_multimoney" &&
      m.tipo !== "reverso_interes" &&
      !m.fijoPagadoId &&
      !m.tasa0Id
    ) {
      const d = parseISO(m.fecha).getDate();
      if (porDia[d]) {
        if (m.moneda === "USD") porDia[d].usd += Number(m.monto) || 0;
        else porDia[d].crc += Number(m.monto) || 0;
        porDia[d].items.push(m);
      }
    }
  });

  // Fijos del mes (para visualizar días pesados del mes)
  (config.gastosFijos || []).forEach((f) => {
    (f.dias || []).forEach((diaFijo) => {
      const d = Math.min(Number(diaFijo), totalDias);
      const cobro = Number(f.montoPorCobro || f.monto) || 0;
      if (porDia[d]) {
        if (f.moneda === "USD") porDia[d].usd += cobro;
        else porDia[d].crc += cobro;
        porDia[d].items.push({
          comercio: `${f.nombre} (Fijo)`,
          monto: cobro,
          moneda: f.moneda,
          categoria: f.categoria,
          esFijo: true
        });
      }
    });
  });

  let celdas = "";
  for (let i = 0; i < offsetLunes; i++) {
    celdas += `<div class="cal-cell empty"></div>`;
  }

  for (let d = 1; d <= totalDias; d++) {
    const iso = `${ymSeleccionado}-${String(d).padStart(2, "0")}`;
    const info = porDia[d];
    const esHoy = iso === hoy;
    const esSel = iso === diaSeleccionado;
    celdas += `
      <div class="cal-cell ${esHoy ? "today" : ""} ${esSel ? "selected" : ""}" data-action="seleccionar-dia-cal" data-iso="${iso}">
        <div class="cal-day-num">${d}</div>
        <div>
          ${info.crc > 0 ? `<div class="cal-day-amt">${fmtCRC(info.crc)}</div>` : ""}
          ${info.usd > 0 ? `<div class="cal-day-amt" style="color:var(--blue);">${fmtUSD(info.usd)}</div>` : ""}
        </div>
      </div>`;
  }

  const dSelNum = diaSeleccionado?.startsWith(ymSeleccionado)
    ? parseISO(diaSeleccionado).getDate()
    : null;
  const detalleDia = dSelNum && porDia[dSelNum] ? porDia[dSelNum] : null;

  return `
    <div class="card">
      <div class="section-title">
        <span>Calendario — ${fmtMesAnio(ymSeleccionado)}</span>
        <div style="display:flex; gap:4px;">
          <button class="btn btn-sm" data-action="cambiar-mes-cal" data-ym="${sumarMesesYM(ymSeleccionado, -1)}">◀</button>
          <button class="btn btn-sm" data-action="cambiar-mes-cal" data-ym="${sumarMesesYM(ymSeleccionado, 1)}">▶</button>
        </div>
      </div>
      <div class="cal-grid">
        <div class="cal-dow">L</div><div class="cal-dow">M</div><div class="cal-dow">K</div>
        <div class="cal-dow">J</div><div class="cal-dow">V</div><div class="cal-dow">S</div><div class="cal-dow">D</div>
        ${celdas}
      </div>
    </div>

    ${
      detalleDia
        ? `
      <div class="card">
        <div class="section-title">
          <span>Detalle del ${fmtFechaCorta(diaSeleccionado)}</span>
          <span class="mono">${fmtCRC(detalleDia.crc)}${detalleDia.usd > 0 ? ` · ${fmtUSD(detalleDia.usd)}` : ""}</span>
        </div>
        ${
          detalleDia.items.length === 0
            ? '<div class="stat-label">Sin gastos registrados este día.</div>'
            : `<div class="mov-list">
                ${detalleDia.items
                  .map(
                    (it) => `
                  <div class="mov-row" style="padding:8px 0;">
                    <div class="mov-top">
                      <div>
                        <div style="font-weight:700; font-size:13.5px;">${esc(it.comercio)}</div>
                        <div class="mov-meta">${esc(it.categoria || "")}</div>
                      </div>
                      <div class="mov-amount">${fmtMonto(it.monto, it.moneda)}</div>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>`
        : ""
    }
  `;
}

/**
 * 6. AÑO
 */
export function renderAnio(config, todosMovimientos, anio) {
  const resumen = calcularResumenAnual(config, todosMovimientos, anio);

  const filas = resumen
    .map(
      (r) => `
      <tr>
        <td style="font-weight:700;">${esc(r.nombreMes)}</td>
        <td class="mono" style="color:var(--accent);">${fmtCRC(r.ingresosCRC)}</td>
        <td class="mono">${fmtCRC(r.fijosCRC)}${r.fijosUSD > 0 ? ` + ${fmtUSD(r.fijosUSD)}` : ""}</td>
        <td class="mono">${fmtCRC(r.comprasCRC)}${r.comprasUSD > 0 ? ` + ${fmtUSD(r.comprasUSD)}` : ""}</td>
        <td class="mono">${fmtCRC(r.metasCRC)}</td>
        <td class="mono" style="font-weight:800; color:${r.netoCRC < 0 ? "var(--danger)" : "var(--accent)"};">
          ${fmtCRC(r.netoCRC)}
        </td>
      </tr>`
    )
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Resumen anual ${anio}</span>
        <div style="display:flex; gap:4px;">
          <button class="btn btn-sm" data-action="cambiar-anio" data-anio="${anio - 1}">◀ ${anio - 1}</button>
          <button class="btn btn-sm" data-action="cambiar-anio" data-anio="${anio + 1}">${anio + 1} ▶</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="clean-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Ingresos</th>
              <th>Fijos</th>
              <th>Tarjetas/Var</th>
              <th>Metas</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
    </div>
  `;
}

/**
 * 10. FIJOS Y METAS (+ Saldo e Ingresos extra)
 */
export function renderFijosYMetas(p, config) {
  const varCfg = config.ingresos?.variables || {};
  const regMes = varCfg.registrosMensuales?.[p.ymHoy];

  const metasHTML = (config.metas || [])
    .map(
      (m) => `
      <div class="mov-row">
        <div class="mov-top">
          <div>
            <div class="mov-merchant">
              ${esc(m.nombre)}
              ${m.saleDeCuenta ? '<span class="badge badge-ok">Sale de cuenta BAC</span>' : '<span class="badge badge-blue">Rebajado en planilla</span>'}
            </div>
            <div class="mov-meta">
              ${m.nota ? esc(m.nota) : `Días ${(m.dias || []).join(" y ")} · ${fmtMonto(m.cuotaPorEvento || m.cuotaMensual, m.moneda)} por evento`}
            </div>
          </div>
          <div class="mov-amount">${fmtMonto(m.cuotaMensual, m.moneda)}/mes</div>
        </div>
        <div class="mov-controls">
          <button class="btn btn-sm" data-action="editar-meta" data-id="${esc(m.id)}">Editar cuota</button>
        </div>
      </div>`
    )
    .join("");

  const fijosLista = p.fijosEstadoMes || config.gastosFijos || [];
  const fijosHTML = fijosLista
    .map((f) => {
      const totalC = f.totalCobros || 1;
      const cubiertos = f.cobrosCubiertos || 0;
      const pendientes = f.cobrosPendientes ?? totalC;
      const badgeEstado =
        pendientes === 0
          ? `<span class="badge badge-ok">✓ Pagado${totalC > 1 ? ` (${cubiertos}/${totalC})` : ""}</span>`
          : cubiertos > 0
            ? `<span class="badge badge-warn">${cubiertos}/${totalC} pagados</span>`
            : `<span class="badge">Pendiente</span>`;

      return `
      <div class="mov-row">
        <div class="mov-top">
          <div>
            <div class="mov-merchant">
              ${esc(f.nombre)}
              ${badgeEstado}
              ${f.conciliadosSinpe > 0 ? '<span class="badge badge-blue">SINPE conciliado</span>' : ""}
              ${f.cuentaEnPresupuesto === false ? '<span class="badge">Fuera de presupuesto</span>' : ""}
            </div>
            <div class="mov-meta">
              ${esc(f.frecuencia)} (día${(f.dias || []).length > 1 ? "s" : ""} ${(f.dias || []).join(", ")}) ·
              ${f.medio === "cuenta" ? "Cuenta BAC" : `Tarjeta ••${esc(f.ultimos4)}`} · ${esc(f.categoria)}
            </div>
          </div>
          <div class="mov-amount">${fmtMonto(f.monto, f.moneda)}/mes</div>
        </div>
        <div class="mov-controls">
          ${
            f.medio === "cuenta" && pendientes > 0
              ? `<button class="btn btn-sm btn-primary" data-action="abrir-pagar-fijo" data-id="${esc(f.id)}">
                  ✓ Pagar${totalC > 1 ? ` (${fmtMonto(f.montoUnitario, f.moneda)})` : ""}
                </button>`
              : ""
          }
          ${
            cubiertos > 0
              ? `<button class="btn btn-sm" data-action="deshacer-pago-fijo" data-id="${esc(f.id)}">Deshacer pago</button>`
              : ""
          }
          <button class="btn btn-sm" data-action="toggle-presupuesto-fijo" data-id="${esc(f.id)}">
            ${f.cuentaEnPresupuesto === false ? "Incluir en presupuesto" : "Excluir de presupuesto"}
          </button>
          <button class="btn btn-sm" data-action="editar-fijo" data-id="${esc(f.id)}">Editar</button>
          <button class="btn btn-sm btn-danger" data-action="eliminar-fijo" data-id="${esc(f.id)}">Eliminar</button>
        </div>
      </div>`;
    })
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Cuenta Operativa BAC y Colchón</span>
        <span class="badge mono">Base: ${fmtFechaCorta(config.cuenta?.fechaActualizacion)} ${esc(config.cuenta?.horaActualizacion || "")}</span>
      </div>
      <div class="grid-2">
        <div class="stat-box">
          <div class="stat-label">BAC Colones (efectivo hoy)</div>
          <div class="stat-value">${fmtCRC(p.saldoActual.crc, true)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">BAC Dólares (efectivo hoy)</div>
          <div class="stat-value">${fmtUSD(p.saldoActual.usd)}</div>
        </div>
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">
        Descuenta automáticamente cualquier SINPE Móvil o envío a MultiMoney posterior a la fecha/hora de tu último saldo.
      </div>
      <div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" data-action="abrir-saldo">Actualizar saldo BAC</button>
        <button class="btn btn-sm" data-action="editar-colchon">Editar colchón (${fmtCRC(config.colchon?.montoCRC)})</button>
      </div>
    </div>

    <div class="card" style="border-color: var(--accent);">
      <div class="section-title">
        <span>🔒 Bóveda MultiMoney (No tocar)</span>
        <span class="badge badge-ok">Aislada del presupuesto</span>
      </div>
      <div class="grid-2">
        <div class="stat-box">
          <div class="stat-label">MultiMoney Colones</div>
          <div class="stat-value">${fmtCRC(p.multimoneyActual?.crc || 0, true)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">MultiMoney Dólares</div>
          <div class="stat-value">${fmtUSD(p.multimoneyActual?.usd || 0)}</div>
        </div>
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">
        No se suma a tu disponible para gastar. Cuando pasás plata desde BAC en Traslados, baja BAC y sube acá.
      </div>
      <div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" data-action="abrir-multimoney">Editar saldos MultiMoney</button>
        <button class="btn btn-blue btn-sm" data-action="ir-a-traslados">+ Pasar plata a MultiMoney</button>
      </div>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Ingreso variable de ${fmtMesAnio(p.ymHoy)} (${esc(varCfg.nombre || "Personal Trainer")})</span>
        <span class="badge ${regMes?.confirmado ? "badge-ok" : "badge-warn"}">
          ${regMes?.confirmado ? "Confirmado" : "Pendiente confirmar"}
        </span>
      </div>
      <div style="font-size:13px; color:var(--text-muted); margin-bottom:10px;">
        ${
          regMes?.confirmado
            ? `Monto registrado este mes: <strong class="mono" style="color:var(--text);">${fmtCRC(regMes.monto)}</strong> (${regMes.incluidoEnSaldoCuenta ? "ya incluido en tu saldo actual" : `entra el ${fmtFechaCorta(regMes.fecha)}`}).`
            : `¿Cuánto vas a recibir o recibiste de ${esc(varCfg.nombre)} este mes?`
        }
      </div>
      <button class="btn btn-sm btn-blue" data-action="registrar-variable-mes">
        ${regMes?.confirmado ? "Modificar monto del mes" : "Registrar monto de este mes"}
      </button>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Metas de ahorro</span>
      </div>
      <div class="mov-list">${metasHTML}</div>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Gastos fijos (${(config.gastosFijos || []).length})</span>
        <button class="btn btn-sm btn-primary" data-action="abrir-modal-fijo">+ Nuevo fijo</button>
      </div>
      <div class="mov-list">${fijosHTML}</div>
    </div>
  `;
}

/**
 * 9. TRASLADOS
 */
export function renderTraslados(todosMovimientos, tcVenta) {
  const traslados = todosMovimientos.filter(
    (m) => m.tipo === "traslado" || m.tipo === "traslado_multimoney"
  );

  const lista = traslados
    .map(
      (t) => `
      <div class="mov-row">
        <div class="mov-top">
          <div>
            <div class="mov-merchant">
              ${esc(t.comercio || "Traslado entre cuentas propias")}
              ${
                t.tipo === "traslado_multimoney"
                  ? `<span class="badge ${t.direccionMM === "desde_mm" ? "badge-warn" : "badge-ok"}">${t.direccionMM === "desde_mm" ? "Retiro MultiMoney → BAC" : "Ahorro BAC → MultiMoney"}</span>`
                  : ""
              }
            </div>
            <div class="mov-meta mono">${fmtFechaCorta(t.fecha)} ${esc(t.hora || "")} · No cuenta como gasto</div>
          </div>
          <div class="mov-amount">
            ${
              t.origenMoneda && t.destinoMoneda && t.origenMoneda !== t.destinoMoneda
                ? `${fmtMonto(t.montoOrigen, t.origenMoneda)} → ${fmtMonto(t.montoDestino, t.destinoMoneda)}`
                : fmtMonto(t.monto, t.moneda)
            }
          </div>
        </div>
        <div>
          <button class="btn btn-sm btn-danger" data-action="eliminar-mov" data-id="${esc(t.id)}" data-fecha="${esc(t.fecha)}">Eliminar</button>
        </div>
      </div>`
    )
    .join("");

  return `
    <div class="card">
      <div class="section-title">
        <span>Registrar ahorro MultiMoney o cambio de moneda</span>
        <span class="badge mono">No es gasto</span>
      </div>
      <form id="form-traslado">
        <div class="grid-2">
          <div class="form-row">
            <label>Operación</label>
            <select name="subtipo">
              <option value="ahorro_mm_crc">Ahorro: BAC → MultiMoney (CRC)</option>
              <option value="ahorro_mm_usd">Ahorro: BAC → MultiMoney (USD)</option>
              <option value="compra_usd">Compra dólares (BAC CRC → BAC USD)</option>
              <option value="venta_usd">Venta dólares (BAC USD → BAC CRC)</option>
              <option value="retiro_mm_crc">Retiro emergencia: MultiMoney → BAC (CRC)</option>
              <option value="retiro_mm_usd">Retiro emergencia: MultiMoney → BAC (USD)</option>
            </select>
          </div>
          <div class="form-row">
            <label>Fecha</label>
            <input type="date" name="fecha" required/>
          </div>
        </div>
        <div class="grid-2">
          <div class="form-row">
            <label>Monto (en la moneda elegida o USD a comprar)</label>
            <input type="number" step="0.01" name="montoBase" placeholder="Ej. 100000" required/>
          </div>
          <div class="form-row">
            <label>Tipo de cambio (solo para compra/venta USD)</label>
            <input type="number" step="0.01" name="tc" value="${tcVenta.toFixed(2)}" required/>
          </div>
        </div>
        <div class="form-row">
          <label style="display:flex; align-items:center; gap:8px;">
            <input type="checkbox" name="aplicaAMeta" style="width:18px; min-height:18px;" checked/>
            Si es ahorro a MultiMoney CRC, descontarlo de mi cuota quincenal del Fondo de ahorro
          </label>
        </div>
        <div class="form-row">
          <label>Nota / detalle</label>
          <input type="text" name="nota" placeholder="Ej. Cuota ahorro quincena"/>
        </div>
        <button type="submit" class="btn btn-primary">Guardar operación</button>
      </form>
    </div>

    <div class="card">
      <div class="section-title">
        <span>Historial de traslados (${traslados.length})</span>
      </div>
      ${
        traslados.length === 0
          ? '<div class="stat-label">Sin traslados registrados.</div>'
          : `<div class="mov-list">${lista}</div>`
      }
    </div>
  `;
}
