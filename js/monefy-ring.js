/**
 * MONEFY — Vista icónica del Anillo ("Monefy Ring") con los 14 íconos periféricos,
 * rotación óptima de segmentos para alinear líneas conectoras sin cruces,
 * modo claro/oscuro y filtro interactivo al tocar cualquier ícono.
 */

import { calcularResumenAnual } from "./engine.js";
import { MODELO_BASE_2025_2026 } from "./predictor.js";
import {
  fmtCRC,
  fmtFechaCorta,
  fmtMesAnio,
  fmtMonto,
  fmtUSD,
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
 * Metadatos visuales y trazos SVG limpios (24x24) para las 15 categorías originales de Monefy
 */
export const META_CATEGORIAS_MONEFY = {
  Haircut: {
    color: "#64748b",
    svg: `<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>`
  },
  "Home-Food": {
    color: "#ec4899",
    svg: `<path d="M5 11l2-6h10l2 6"/><path d="M3 11h18l-2 9H5L3 11z"/><line x1="9" y1="14" x2="9" y2="17"/><line x1="12" y1="14" x2="12" y2="17"/><line x1="15" y1="14" x2="15" y2="17"/>`
  },
  "Eating out": {
    color: "#10b981",
    svg: `<path d="M7 3v7a3 3 0 0 0 6 0V3"/><line x1="10" y1="3" x2="10" y2="21"/><path d="M17 3v18"/><path d="M17 3c2.5 1.5 2.5 6.5 0 8"/>`
  },
  Baggy: {
    color: "#34d399",
    svg: `<circle cx="12" cy="14" r="4"/><circle cx="6.5" cy="9.5" r="2"/><circle cx="10" cy="6.5" r="2"/><circle cx="14" cy="6.5" r="2"/><circle cx="17.5" cy="9.5" r="2"/>`
  },
  Car: {
    color: "#6366f1",
    svg: `<path d="M5 16l1.5-5.5A2 2 0 0 1 8.4 9h7.2a2 2 0 0 1 1.9 1.5L19 16"/><rect x="3" y="15" width="18" height="4" rx="1.5"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="19" r="2"/>`
  },
  Padel: {
    color: "#22c55e",
    svg: `<circle cx="10.5" cy="9.5" r="6.5"/><line x1="15.2" y1="14.2" x2="20" y2="19"/><circle cx="19" cy="6" r="2"/>`
  },
  Health: {
    color: "#ef4444",
    svg: `<path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a4 4 0 1 0 4 0z"/><line x1="12" y1="11" x2="12" y2="17"/>`
  },
  Gifts: {
    color: "#f59e0b",
    svg: `<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><line x1="12" y1="8" x2="12" y2="21"/><path d="M12 8H7.5a2.5 2.5 0 1 1 0-5C10 3 12 8 12 8z"/><path d="M12 8h4.5a2.5 2.5 0 1 0 0-5C14 3 12 8 12 8z"/>`
  },
  Phone: {
    color: "#8b5cf6",
    svg: `<rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/>`
  },
  Apartamento: {
    color: "#38bdf8",
    svg: `<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><rect x="9.5" y="13.5" width="5" height="6.5"/>`
  },
  Me: {
    color: "#a855f7",
    svg: `<path d="M8.5 3.5L12 6l3.5-2.5L21 6.5l-2 4-2.5-1V20.5h-9V9.5l-2.5 1-2-4 5.5-3z"/>`
  },
  Uber: {
    color: "#eab308",
    svg: `<path d="M9 6h6l1 3H8l1-3z"/><path d="M5 14l1.5-5h11L19 14"/><rect x="3" y="14" width="18" height="4" rx="1.5"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>`
  },
  "Uber Eats": {
    color: "#f97316",
    svg: `<path d="M6 4h12l-6 7v7"/><line x1="8" y1="20" x2="16" y2="20"/><circle cx="6" cy="5" r="2"/>`
  },
  Gasoline: {
    color: "#f43f5e",
    svg: `<rect x="4" y="4" width="10" height="16" rx="1.5"/><line x1="4" y1="10" x2="14" y2="10"/><path d="M14 8h2.5a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V9l-2.5-2.5"/>`
  },
  Vacaciones: {
    color: "#06b6d4",
    svg: `<path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>`
  }
};

// Los 14 slots en orden estrictamente horario alrededor del centro (190, 223)
const ORDEN_SLOTS_14 = [
  { cat: "Haircut", x: 46, y: 42 },
  { cat: "Home-Food", x: 142, y: 36 },
  { cat: "Eating out", x: 238, y: 36 },
  { cat: "Baggy", x: 334, y: 42 },
  { cat: "Car", x: 342, y: 132 },
  { cat: "Padel", x: 346, y: 223 },
  { cat: "Health", x: 342, y: 314 },
  { cat: "Gifts", x: 334, y: 404 },
  { cat: "Phone", x: 238, y: 410 },
  { cat: "Apartamento", x: 142, y: 410 },
  { cat: "Me", x: 46, y: 404 },
  { cat: "Uber", x: 38, y: 314 },
  { cat: "Uber Eats", x: 34, y: 223 },
  { cat: "Gasoline", x: 38, y: 132 }
];

function distAngularGrados(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return Math.abs(d);
}

function arcoDonutPath(cx, cy, rExt, rInt, iniDeg, finDeg) {
  const span = finDeg - iniDeg;
  if (span >= 359.8) {
    // Círculo completo mediante dos medios arcos
    return [
      arcoDonutPath(cx, cy, rExt, rInt, iniDeg, iniDeg + 179.9),
      arcoDonutPath(cx, cy, rExt, rInt, iniDeg + 179.9, iniDeg + 359.8)
    ].join(" ");
  }
  const rad1 = (iniDeg * Math.PI) / 180;
  const rad2 = (finDeg * Math.PI) / 180;
  const x1 = cx + rExt * Math.cos(rad1);
  const y1 = cy + rExt * Math.sin(rad1);
  const x2 = cx + rExt * Math.cos(rad2);
  const y2 = cy + rExt * Math.sin(rad2);
  const x3 = cx + rInt * Math.cos(rad2);
  const y3 = cy + rInt * Math.sin(rad2);
  const x4 = cx + rInt * Math.cos(rad1);
  const y4 = cy + rInt * Math.sin(rad1);
  const largeArc = span > 180 ? 1 : 0;

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rExt} ${rExt} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rInt} ${rInt} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z"
  ].join(" ");
}

export function renderAnilloMonefy(config, todosMovimientos, opciones) {
  const {
    ymSeleccionado,
    incluirFijos = false,
    categoriaActiva = "",
    tcVenta = 515
  } = opciones;

  // 1. Acumular gastos del mes por categoría (CRC equivalente para proporción, guardando CRC y USD reales)
  const datosCat = {};
  Object.keys(META_CATEGORIAS_MONEFY).forEach((c) => {
    datosCat[c] = { crc: 0, usd: 0, equivCRC: 0, movs: [] };
  });

  todosMovimientos.forEach((m) => {
    if (
      ymDeFecha(m.fecha) !== ymSeleccionado ||
      m.reversado ||
      m.tipo === "traslado" ||
      m.tipo === "traslado_multimoney" ||
      m.tipo === "reverso_interes" ||
      m.tasa0Id
    ) {
      return;
    }
    if (!incluirFijos && m.fijoPagadoId) return;
    // Si incluirFijos es true, los fijos ya se suman desde config.gastosFijos abajo para no duplicar
    if (incluirFijos && m.fijoPagadoId) return;

    const cat = datosCat[m.categoria] ? m.categoria : "Me";
    const monto = Number(m.monto) || 0;
    if (m.moneda === "USD") {
      datosCat[cat].usd += monto;
      datosCat[cat].equivCRC += monto * tcVenta;
    } else {
      datosCat[cat].crc += monto;
      datosCat[cat].equivCRC += monto;
    }
    datosCat[cat].movs.push(m);
  });

  if (incluirFijos) {
    (config.gastosFijos || []).forEach((f) => {
      if (f.cuentaEnPresupuesto === false) return;
      const cat = datosCat[f.categoria] ? f.categoria : "Apartamento";
      const monto = Number(f.monto) || 0;
      if (f.moneda === "USD") {
        datosCat[cat].usd += monto;
        datosCat[cat].equivCRC += monto * tcVenta;
      } else {
        datosCat[cat].crc += monto;
        datosCat[cat].equivCRC += monto;
      }
      datosCat[cat].movs.push({
        id: f.id,
        comercio: `${f.nombre} (Gasto fijo)`,
        fecha: `${ymSeleccionado}-${String((f.dias || [15])[0]).padStart(2, "0")}`,
        monto,
        moneda: f.moneda || "CRC",
        categoria: cat,
        esFijoVirtual: true
      });
    });
  }

  // Si en este mes hubo gasto en "Vacaciones", asignarle temporalmente un slot libre (0%) del anillo
  const slots = ORDEN_SLOTS_14.map((s) => ({ ...s }));
  if (datosCat.Vacaciones.equivCRC > 0) {
    const idxLibre = slots.findIndex((s) => datosCat[s.cat].equivCRC === 0);
    if (idxLibre >= 0) {
      slots[idxLibre].cat = "Vacaciones";
    }
  }

  const totalEquivCRC = slots.reduce((acc, s) => acc + datosCat[s.cat].equivCRC, 0);
  const totalPuroCRC = slots.reduce((acc, s) => acc + datosCat[s.cat].crc, 0);
  const totalPuroUSD = slots.reduce((acc, s) => acc + datosCat[s.cat].usd, 0);

  // Ingresos del mes para mostrar en verde al centro del anillo
  const [anioSel, mesSel] = ymSeleccionado.split("-").map(Number);
  const anual = calcularResumenAnual(config, todosMovimientos, anioSel);
  const infoMesAnual = anual.find((x) => x.mesNumero === mesSel);
  const ingresosMesCRC = infoMesAnual?.ingresosCRC || (Number(config.ingresos?.salario?.netoQuincenal) || 0) * 2;

  // Coordenadas del centro del anillo
  const cx = 190;
  const cy = 223;
  const rExtBase = 84;
  const rIntBase = 54;

  // Calcular ángulos de cada ícono respecto al centro
  const slotsConAngulo = slots.map((s) => {
    const d = datosCat[s.cat];
    const pct = totalEquivCRC > 0 ? (d.equivCRC / totalEquivCRC) * 100 : 0;
    const angIcono = (Math.atan2(s.y - cy, s.x - cx) * 180) / Math.PI;
    return { ...s, ...d, pct, angIcono };
  });

  const activos = slotsConAngulo.filter((s) => s.equivCRC > 0);

  // Encontrar el ángulo inicial óptimo para que cada tajada apunte lo más directo posible a su ícono
  let mejorStartDeg = -90;
  if (activos.length > 1) {
    let menorCosto = Infinity;
    for (let cand = 0; cand < 360; cand += 4) {
      let cursor = cand;
      let costo = 0;
      for (const s of activos) {
        const span = (s.equivCRC / totalEquivCRC) * 360;
        const mid = cursor + span / 2;
        const dist = distAngularGrados(mid, s.angIcono);
        costo += dist * dist * Math.sqrt(s.pct);
        cursor += span;
      }
      if (costo < menorCosto) {
        menorCosto = costo;
        mejorStartDeg = cand;
      }
    }
  } else if (activos.length === 1) {
    mejorStartDeg = activos[0].angIcono - 180;
  }

  // Construir segmentos del anillo y líneas conectoras
  let pathsAnillo = "";
  let lineasConectoras = "";

  if (activos.length === 0) {
    pathsAnillo = `<circle cx="${cx}" cy="${cy}" r="${(rExtBase + rIntBase) / 2}" fill="none" stroke="var(--border)" stroke-width="${rExtBase - rIntBase}" opacity="0.65"/>`;
  } else {
    let angCursor = mejorStartDeg;
    const gap = activos.length > 1 ? 1.2 : 0;

    activos.forEach((s) => {
      const meta = META_CATEGORIAS_MONEFY[s.cat] || { color: "#10b981" };
      const span = (s.equivCRC / totalEquivCRC) * 360;
      const ini = angCursor + gap / 2;
      const fin = angCursor + Math.max(gap, span - gap / 2);
      const esSel = categoriaActiva === s.cat;
      const atenuado = categoriaActiva && !esSel;
      const rE = esSel ? rExtBase + 6 : rExtBase;

      const dPath = arcoDonutPath(cx, cy, rE, rIntBase, ini, fin);
      pathsAnillo += `
        <path
          d="${dPath}"
          fill="${meta.color}"
          opacity="${atenuado ? "0.32" : "0.95"}"
          style="cursor:pointer; transition: opacity 0.2s ease;"
          data-action="toggle-cat-anillo"
          data-cat="${esc(s.cat)}"
        />`;

      // Línea conectora desde el punto del segmento hacia el ícono (si >= 1.5% o está seleccionada)
      if (s.pct >= 1.5 || esSel) {
        const angLinea = activos.length === 1 ? s.angIcono : angCursor + span / 2;
        const radL = (angLinea * Math.PI) / 180;
        const lx1 = cx + (rE + 4) * Math.cos(radL);
        const ly1 = cy + (rE + 4) * Math.sin(radL);

        const dx = s.x - lx1;
        const dy = s.y - ly1;
        const len = Math.hypot(dx, dy) || 1;
        const offsetIcono = 26;
        const lx2 = s.x - (dx / len) * offsetIcono;
        const ly2 = s.y - (dy / len) * offsetIcono;

        lineasConectoras += `
          <line
            x1="${lx1.toFixed(1)}"
            y1="${ly1.toFixed(1)}"
            x2="${lx2.toFixed(1)}"
            y2="${ly2.toFixed(1)}"
            stroke="${meta.color}"
            stroke-width="${esSel ? "2" : "1.3"}"
            opacity="${atenuado ? "0.2" : "0.75"}"
          />`;
      }

      angCursor += span;
    });
  }

  // Construir los 14 íconos periféricos interactivos
  const iconosSVG = slotsConAngulo
    .map((s) => {
      const meta = META_CATEGORIAS_MONEFY[s.cat] || { color: "#94a3b8", svg: "" };
      const tieneGasto = s.equivCRC > 0;
      const esSel = categoriaActiva === s.cat;
      const opacidad = esSel ? 1 : tieneGasto ? 0.96 : 0.4;
      const pctTexto =
        s.pct >= 1
          ? `${Math.round(s.pct)}%`
          : s.pct > 0
            ? "<1%"
            : "";

      return `
        <g
          transform="translate(${s.x}, ${s.y})"
          style="cursor:pointer;"
          opacity="${opacidad}"
          data-action="toggle-cat-anillo"
          data-cat="${esc(s.cat)}"
        >
          <circle
            cx="0"
            cy="0"
            r="22"
            fill="${esSel ? meta.color : "var(--bg-elevated)"}"
            fill-opacity="${esSel ? "0.22" : tieneGasto ? "0.9" : "0.45"}"
            stroke="${esSel ? meta.color : tieneGasto ? meta.color : "var(--border)"}"
            stroke-width="${esSel ? "2.2" : "1.3"}"
          />
          <g
            transform="translate(-11, -11) scale(0.92)"
            fill="none"
            stroke="${meta.color}"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            ${meta.svg}
          </g>
          ${
            pctTexto
              ? `<text
                  x="0"
                  y="33"
                  text-anchor="middle"
                  fill="var(--text)"
                  font-family="var(--font-mono)"
                  font-size="10.5"
                  font-weight="800"
                >${pctTexto}</text>`
              : `<text
                  x="0"
                  y="32"
                  text-anchor="middle"
                  fill="var(--text-muted)"
                  font-size="9.5"
                  font-weight="600"
                >${esc(s.cat.length > 9 ? s.cat.slice(0, 8) + "…" : s.cat)}</text>`
          }
        </g>`;
    })
    .join("");

  // Texto central del anillo
  const infoCatSel = categoriaActiva ? datosCat[categoriaActiva] : null;
  const pctSel =
    infoCatSel && totalEquivCRC > 0
      ? Math.round((infoCatSel.equivCRC / totalEquivCRC) * 100)
      : 0;
  const colorSel = META_CATEGORIAS_MONEFY[categoriaActiva]?.color || "var(--accent)";

  const centroSVG = categoriaActiva
    ? `
      <g style="cursor:pointer;" data-action="limpiar-cat-anillo">
        <text x="${cx}" y="${cy - 18}" text-anchor="middle" fill="${colorSel}" font-size="12" font-weight="800">
          ${esc(categoriaActiva)} (${pctSel}%)
        </text>
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="var(--text)" font-family="var(--font-mono)" font-size="15.5" font-weight="800">
          ${fmtCRC(infoCatSel?.crc || 0)}
        </text>
        ${
          (infoCatSel?.usd || 0) > 0
            ? `<text x="${cx}" y="${cy + 21}" text-anchor="middle" fill="var(--blue)" font-family="var(--font-mono)" font-size="11.5" font-weight="700">${fmtUSD(infoCatSel.usd)}</text>`
            : `<text x="${cx}" y="${cy + 21}" text-anchor="middle" fill="var(--text-muted)" font-size="10">Tocá para ver todo</text>`
        }
      </g>`
    : `
      <g style="cursor:pointer;" data-action="abrir-modal-mov">
        <text x="${cx}" y="${cy - 8}" text-anchor="middle" fill="var(--accent)" font-family="var(--font-mono)" font-size="14" font-weight="800">
          +${fmtCRC(ingresosMesCRC)}
        </text>
        <text x="${cx}" y="${cy + 13}" text-anchor="middle" fill="var(--danger)" font-family="var(--font-mono)" font-size="15" font-weight="800">
          -${fmtCRC(totalPuroCRC)}
        </text>
        ${
          totalPuroUSD > 0
            ? `<text x="${cx}" y="${cy + 29}" text-anchor="middle" fill="var(--danger)" font-family="var(--font-mono)" font-size="10.5" font-weight="700">-${fmtUSD(totalPuroUSD)}</text>`
            : ""
        }
      </g>`;

  // Panel inferior: detalle de la categoría seleccionada o ranking limpio de las activas
  let panelInferiorHTML = "";
  if (categoriaActiva && infoCatSel) {
    const baseHist =
      Number(MODELO_BASE_2025_2026.presupuestoVariableCategoriasCRC?.[categoriaActiva]) || 0;
    panelInferiorHTML = `
      <div class="card">
        <div class="section-title">
          <span style="display:flex; align-items:center; gap:8px;">
            <span class="tc-dot" style="background:${colorSel};"></span>
            ${esc(categoriaActiva)} en ${fmtMesAnio(ymSeleccionado)}
          </span>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-sm btn-primary" data-action="abrir-modal-mov-cat" data-cat="${esc(categoriaActiva)}">+ Gasto aquí</button>
            <button class="btn btn-sm" data-action="limpiar-cat-anillo">Ver todas</button>
          </div>
        </div>
        ${
          baseHist > 0
            ? `<div style="font-size:12px; color:var(--text-muted); margin-bottom:10px;">
                Tu promedio variable 2025–2026 en <strong>${esc(categoriaActiva)}</strong>: <span class="mono">${fmtCRC(baseHist)}/mes</span>
              </div>`
            : ""
        }
        ${
          infoCatSel.movs.length === 0
            ? `<div class="stat-label">Sin movimientos en ${esc(categoriaActiva)} este mes.</div>`
            : `<div class="mov-list">
                ${infoCatSel.movs
                  .map(
                    (m) => `
                  <div class="mov-row" style="padding:9px 0;">
                    <div class="mov-top">
                      <div>
                        <div class="mov-merchant">${esc(m.comercio)}</div>
                        <div class="mov-meta mono">${fmtFechaCorta(m.fecha)}</div>
                      </div>
                      <div class="mov-amount">${fmtMonto(m.monto, m.moneda)}</div>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>`;
  } else {
    const ranking = [...slotsConAngulo]
      .filter((s) => s.equivCRC > 0)
      .sort((a, b) => b.equivCRC - a.equivCRC);

    panelInferiorHTML = `
      <div class="card">
        <div class="section-title">
          <span>Desglose del anillo (${ranking.length} activas)</span>
          <button class="btn btn-sm btn-primary" data-action="abrir-modal-mov">+ Agregar gasto</button>
        </div>
        ${
          ranking.length === 0
            ? `<div class="stat-label">Aún no hay gastos en este filtro para ${fmtMesAnio(ymSeleccionado)}. Probá cambiar a <strong>Todo (con fijos)</strong> arriba o agregá un movimiento.</div>`
            : `<div class="mov-list">
                ${ranking
                  .map((r) => {
                    const col = META_CATEGORIAS_MONEFY[r.cat]?.color || "#10b981";
                    return `
                    <div class="mov-row" style="padding:9px 0; cursor:pointer;" data-action="toggle-cat-anillo" data-cat="${esc(r.cat)}">
                      <div class="mov-top" style="align-items:center;">
                        <div style="display:flex; align-items:center; gap:9px;">
                          <span class="tc-dot" style="background:${col}; width:10px; height:10px; border-radius:999px;"></span>
                          <div>
                            <div style="font-weight:700; font-size:13.5px;">${esc(r.cat)}</div>
                            <div class="mov-meta mono">${Math.round(r.pct)}% del total · ${r.movs.length} registro(s)</div>
                          </div>
                        </div>
                        <div class="mov-amount">
                          <div>${fmtCRC(r.crc)}</div>
                          ${r.usd > 0 ? `<div style="font-size:11.5px; color:var(--blue);">${fmtUSD(r.usd)}</div>` : ""}
                        </div>
                      </div>
                    </div>`;
                  })
                  .join("")}
              </div>`
        }
      </div>`;
  }

  return `
    <div class="card" style="padding:14px 10px 12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; padding:0 6px 8px;">
        <button class="btn btn-sm" data-action="cambiar-mes-anillo" data-ym="${sumarMesesYM(ymSeleccionado, -1)}">◀</button>
        <div style="text-align:center;">
          <div style="font-weight:800; font-size:16px; letter-spacing:-0.02em;">${fmtMesAnio(ymSeleccionado)}</div>
        </div>
        <button class="btn btn-sm" data-action="cambiar-mes-anillo" data-ym="${sumarMesesYM(ymSeleccionado, 1)}">▶</button>
      </div>

      <div style="display:flex; justify-content:center; gap:6px; margin-bottom:4px;">
        <button
          class="btn btn-sm ${!incluirFijos ? "btn-primary" : ""}"
          data-action="modo-anillo-fijos"
          data-fijos="0"
        >
          ✨ Solo variables
        </button>
        <button
          class="btn btn-sm ${incluirFijos ? "btn-primary" : ""}"
          data-action="modo-anillo-fijos"
          data-fijos="1"
        >
          🏠 Todo (con fijos)
        </button>
      </div>

      <svg
        viewBox="0 0 380 448"
        style="width:100%; max-width:410px; height:auto; display:block; margin:0 auto; user-select:none;"
      >
        ${lineasConectoras}
        ${pathsAnillo}
        ${centroSVG}
        ${iconosSVG}
      </svg>
    </div>

    ${panelInferiorHTML}
  `;
}
