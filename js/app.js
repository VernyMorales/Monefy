/**
 * MONEFY — Controlador principal de la PWA
 */

import { MonefyDB } from "./db.js";
import { calcularPanoramaActual, recomendarTarjetaHoy } from "./engine.js";
import {
  esModoPrivado,
  fmtCRC,
  fmtFechaCorta,
  fmtUSD,
  hoyISO,
  ymDeFecha
} from "./format.js";
import {
  ICONOS_GALERIA,
  obtenerMetaCategoria,
  PALETA_COLORES_MONEFY,
  renderAnilloMonefy
} from "./monefy-ring.js";
import {
  renderAnio,
  renderCalendario,
  renderCategorias,
  renderCortes,
  renderFijosYMetas,
  renderFuturo,
  renderMovimientos,
  renderResumen,
  renderTasa0,
  renderTraslados
} from "./views.js";

const db = new MonefyDB();

const SUBTABS_POR_GRUPO = {
  resumen: [],
  cortes: [
    { id: "cortes", label: "3. Cortes" },
    { id: "tasa0", label: "8. Tasa 0" }
  ],
  gastos: [
    { id: "anillo", label: "Anillo" },
    { id: "movimientos", label: "Movimientos" },
    { id: "categorias", label: "Barras" },
    { id: "calendario", label: "Calendario" }
  ],
  futuro: [
    { id: "futuro", label: "2. Futuro" },
    { id: "anio", label: "6. Año" }
  ],
  cuentas: [
    { id: "fijos", label: "10. Fijos y metas" },
    { id: "traslados", label: "9. Traslados" }
  ]
};

const state = {
  grupoActivo: "resumen",
  vistaActiva: "resumen",
  filtrosMov: { q: "", tarjeta: "todas", categoria: "todas", ym: "todos" },
  ymCategorias: "",
  ymCalendario: "",
  ymAnillo: "",
  anilloModoFijos: localStorage.getItem("monefy_ring_fijos"),
  anilloCategoriaActiva: "",
  diaCalendario: "",
  anioResumen: 2026,
  modoPrediccion: localStorage.getItem("monefy_pred_mode") || "esperado",
  modoEscenarioFuturo: localStorage.getItem("monefy_fut_mode") || "esperado",
  gastoVarFuturoCRC: 775000
};

async function iniciarApp() {
  aplicarTemaInicial();
  registrarServiceWorker();

  const hoy = hoyISO();
  state.ymCategorias = ymDeFecha(hoy);
  state.ymCalendario = ymDeFecha(hoy);
  state.ymAnillo = ymDeFecha(hoy);
  state.diaCalendario = hoy;
  state.anioResumen = Number(hoy.slice(0, 4)) || 2026;

  await db.inicializar();
  configurarEventosGlobales();
  renderizarTodo();
}

function aplicarTemaInicial() {
  const guardado = localStorage.getItem("monefy_theme");
  const prefiereOscuro = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const tema = guardado || (prefiereOscuro ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", tema);
}

function alternarTema() {
  const actual = document.documentElement.getAttribute("data-theme") || "dark";
  const nuevo = actual === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", nuevo);
  localStorage.setItem("monefy_theme", nuevo);
}

function actualizarBotonPrivacidad() {
  const btn = document.getElementById("btn-privacidad");
  if (!btn) return;
  const oculto = esModoPrivado();
  btn.textContent = oculto ? "🙈" : "👁️";
  btn.title = oculto ? "Mostrar montos" : "Ocultar montos";
}

function alternarPrivacidad() {
  const nuevo = esModoPrivado() ? "0" : "1";
  localStorage.setItem("monefy_privacy", nuevo);
  actualizarBotonPrivacidad();
  renderizarTodo();
  mostrarToast(nuevo === "1" ? "Modo discreto activado" : "Montos visibles");
}

function registrarServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function mostrarToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function actualizarIndicadorSync() {
  const dot = document.getElementById("sync-dot");
  if (!dot) return;
  dot.className = "sync-dot";
  if (db.syncMeta.estado === "conectado") dot.classList.add("ok");
  else if (db.syncMeta.estado === "error") dot.classList.add("err");
}

function renderizarSubtabs() {
  const wrap = document.getElementById("subtabs-wrap");
  const lista = SUBTABS_POR_GRUPO[state.grupoActivo] || [];
  if (lista.length === 0) {
    wrap.innerHTML = "";
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";
  wrap.innerHTML = `
    <div class="subtabs">
      ${lista
        .map(
          (st) => `
        <button class="subtab-btn ${state.vistaActiva === st.id ? "active" : ""}" data-subtab="${st.id}">
          ${st.label}
        </button>`
        )
        .join("")}
    </div>
  `;
}

function renderizarTodo(preservarFocoBusqueda = false) {
  actualizarIndicadorSync();
  actualizarBotonPrivacidad();
  renderizarSubtabs();

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.group === state.grupoActivo);
  });

  const hoy = hoyISO();
  const todosMovs = db.getTodosMovimientos();
  const panorama = calcularPanoramaActual(db.config, todosMovs, hoy, state.modoPrediccion);
  const main = document.getElementById("main-content");

  let cursorPos = null;
  if (preservarFocoBusqueda) {
    const inputQ = main.querySelector('input[data-action="filtro-q"]');
    if (inputQ) cursorPos = inputQ.selectionStart;
  }

  switch (state.vistaActiva) {
    case "resumen":
      main.innerHTML = renderResumen(panorama, db.config);
      break;
    case "cortes":
      main.innerHTML = renderCortes(panorama);
      break;
    case "tasa0":
      main.innerHTML = renderTasa0(db.config, hoy);
      break;
    case "anillo": {
      // Si el usuario aún no eligió modo del anillo, mostrar Variables si hay movimientos variables en el mes; si no, mostrar Todo con fijos
      const hayVariablesMes = todosMovs.some(
        (m) =>
          ymDeFecha(m.fecha) === state.ymAnillo &&
          !m.reversado &&
          !m.fijoPagadoId &&
          !m.tasa0Id &&
          m.tipo !== "traslado" &&
          m.tipo !== "traslado_multimoney" &&
          m.tipo !== "reverso_interes"
      );
      const incluirFijos =
        state.anilloModoFijos === null
          ? !hayVariablesMes
          : state.anilloModoFijos === "1";

      main.innerHTML = renderAnilloMonefy(db.config, todosMovs, {
        ymSeleccionado: state.ymAnillo,
        incluirFijos,
        categoriaActiva: state.anilloCategoriaActiva,
        tcVenta: panorama.tcVenta
      });
      break;
    }
    case "movimientos":
      main.innerHTML = renderMovimientos(db.config, todosMovs, state.filtrosMov);
      break;
    case "categorias":
      main.innerHTML = renderCategorias(db.config, todosMovs, state.ymCategorias, hoy);
      break;
    case "calendario":
      main.innerHTML = renderCalendario(
        db.config,
        todosMovs,
        state.ymCalendario,
        state.diaCalendario,
        hoy
      );
      break;
    case "futuro":
      main.innerHTML = renderFuturo(
        panorama,
        db.config,
        todosMovs,
        state.gastoVarFuturoCRC,
        state.modoEscenarioFuturo
      );
      break;
    case "anio":
      main.innerHTML = renderAnio(db.config, todosMovs, state.anioResumen);
      break;
    case "fijos":
      main.innerHTML = renderFijosYMetas(panorama, db.config);
      break;
    case "traslados":
      main.innerHTML = renderTraslados(todosMovs, panorama.tcVenta);
      const fechaTraslado = main.querySelector('#form-traslado input[name="fecha"]');
      if (fechaTraslado) fechaTraslado.value = hoy;
      break;
    default:
      main.innerHTML = renderResumen(panorama, db.config);
  }

  if (preservarFocoBusqueda && cursorPos !== null) {
    const nuevoInput = main.querySelector('input[data-action="filtro-q"]');
    if (nuevoInput) {
      nuevoInput.focus();
      nuevoInput.setSelectionRange(cursorPos, cursorPos);
    }
  }
}

/* ==================== MODALES ==================== */
function abrirModal(html) {
  const backdrop = document.getElementById("modal-backdrop");
  const sheet = document.getElementById("modal-sheet");
  sheet.innerHTML = html;
  backdrop.classList.add("open");
}

function cerrarModal() {
  document.getElementById("modal-backdrop").classList.remove("open");
}

function mostrarModalQueTarjetaUso() {
  const hoy = hoyISO();
  const panorama = calcularPanoramaActual(db.config, db.getTodosMovimientos(), hoy);
  const ranking = recomendarTarjetaHoy(panorama.tarjetas);
  const mejor = ranking[0];

  abrirModal(`
    <div class="section-title">
      <span>¿Qué tarjeta uso hoy (${fmtFechaCorta(hoy)})?</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    ${
      mejor
        ? `
      <div class="card hero-card" style="margin-bottom:12px;">
        <div class="hero-label">Recomendada hoy</div>
        <div style="font-size:22px; font-weight:800; margin-top:4px;">
          ${mejor.banco} <span class="mono">••${mejor.ultimos4}</span>
        </div>
        <div class="hero-sub" style="margin-top:4px;">
          Te da <strong class="mono">${mejor.diasFinanciamientoHoy} días</strong> para pagarla (${fmtFechaCorta(mejor.fechaPagoAbierto)}) y faltan <strong class="mono">${mejor.diasParaCorte} días</strong> para su corte (${fmtFechaCorta(mejor.fechaFinAbierto)}).
        </div>
      </div>`
        : ""
    }
    <div class="mov-list">
      ${ranking
        .map(
          (t, i) => `
        <div class="mov-row">
          <div class="mov-top">
            <div>
              <div style="font-weight:700;">#${i + 1} · ${t.banco} <span class="mono">••${t.ultimos4}</span></div>
              <div class="mov-meta">
                Corta en <span class="mono">${t.diasParaCorte}d</span> (${fmtFechaCorta(t.fechaFinAbierto)}) · Pago en <span class="mono">${t.diasFinanciamientoHoy}d</span> (${fmtFechaCorta(t.fechaPagoAbierto)})
              </div>
            </div>
            <div class="mov-amount">
              <div>${fmtCRC(t.gastadoAbiertoCRC)}</div>
              ${t.gastadoAbiertoUSD > 0 ? `<div style="font-size:11px; color:var(--text-muted);">${fmtUSD(t.gastadoAbiertoUSD)}</div>` : ""}
            </div>
          </div>
        </div>`
        )
        .join("")}
    </div>
  `);
}

function mostrarModalConexion() {
  abrirModal(`
    <div class="section-title">
      <span>Conexión Google Apps Script (Gmail + Drive)</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-conexion">
      <div class="form-row">
        <label>URL de implementación (/exec)</label>
        <input type="url" name="url" placeholder="https://script.google.com/macros/s/.../exec" value="${db.creds.url || ""}" required/>
      </div>
      <div class="form-row">
        <label>Clave secreta (CLAVE_SECRETA)</label>
        <input type="password" name="key" placeholder="Tu contraseña del script" value="${db.creds.key || ""}" required/>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:12px;">
        Tus credenciales se guardan únicamente en este dispositivo. Última sync: <strong>${db.syncMeta.ultimaSync || "Aún no sincronizado"}</strong>
        ${db.syncMeta.ultimoError ? `<div style="color:var(--danger); margin-top:4px;">Último error: ${db.syncMeta.ultimoError}</div>` : ""}
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="submit" class="btn btn-primary">Guardar y conectar</button>
        <button type="button" class="btn btn-blue" data-action="forzar-subida-drive">Subir datos actuales a Drive</button>
      </div>
    </form>
  `);
}

function horaActualCR() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Costa_Rica",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
}

function mostrarModalSaldo() {
  const c = db.config.cuenta || {};
  const p = calcularPanoramaActual(db.config, db.getTodosMovimientos(), hoyISO());
  abrirModal(`
    <div class="section-title">
      <span>Actualizar saldo de Cuenta BAC</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-saldo">
      <div class="form-row">
        <label>Saldo actual en Colones (CRC)</label>
        <input type="number" step="0.01" name="saldoCRC" value="${Number(p.saldoActual.crc || 0).toFixed(2)}" required/>
      </div>
      <div class="form-row">
        <label>Saldo actual en Dólares (USD)</label>
        <input type="number" step="0.01" name="saldoUSD" value="${Number(p.saldoActual.usd || 0).toFixed(2)}" required/>
      </div>
      <div class="form-row">
        <label>Fecha del saldo</label>
        <input type="date" name="fecha" value="${hoyISO()}" required/>
      </div>
      <div class="form-row">
        <label style="display:flex; align-items:center; gap:8px;">
          <input type="checkbox" name="incluyeEventosDeFecha" style="width:18px; min-height:18px;" ${c.incluyeEventosDeFecha !== false ? "checked" : ""}/>
          Este saldo ya incluye los ingresos/pagos programados de esa fecha
        </label>
      </div>
      <button type="submit" class="btn btn-primary">Guardar saldo BAC</button>
    </form>
  `);
}

function mostrarModalMultiMoney() {
  const p = calcularPanoramaActual(db.config, db.getTodosMovimientos(), hoyISO());
  abrirModal(`
    <div class="section-title">
      <span>🔒 Saldos de Bóveda MultiMoney</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-multimoney">
      <div class="form-row">
        <label>Ahorrado en MultiMoney Colones (CRC)</label>
        <input type="number" step="0.01" name="mmCRC" value="${Number(p.multimoneyActual?.crc || 0).toFixed(2)}" required/>
      </div>
      <div class="form-row">
        <label>Ahorrado en MultiMoney Dólares (USD)</label>
        <input type="number" step="0.01" name="mmUSD" value="${Number(p.multimoneyActual?.usd || 0).toFixed(2)}" required/>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:12px;">
        Esta plata se mantiene aislada de tu disponible mensual para que no la toques. Los envíos nuevos desde BAC se sumarán acá automáticamente.
      </div>
      <button type="submit" class="btn btn-primary">Guardar MultiMoney</button>
    </form>
  `);
}

function mostrarModalAsociarFijo(mov) {
  const fijos = (db.config.gastosFijos || []).filter((f) => f.medio === "cuenta");
  abrirModal(`
    <div class="section-title">
      <span>Asociar SINPE a un Gasto Fijo</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <div style="font-size:13px; color:var(--text-muted); margin-bottom:12px;">
      <strong>${mov.comercio}</strong> (${mov.moneda === "USD" ? fmtUSD(mov.monto) : fmtCRC(mov.monto)}) ya rebajó tu saldo BAC. Elegí qué fijo pagaste para no volverlo a restar este mes:
    </div>
    <form id="form-asociar-fijo" data-id="${mov.id}" data-fecha="${mov.fecha}">
      <div class="form-row">
        <label>Gasto fijo correspondiente</label>
        <select name="fijoId">
          <option value="">— Ninguno (es un gasto normal) —</option>
          ${fijos
            .map(
              (f) =>
                `<option value="${f.id}" ${mov.fijoPagadoId === f.id ? "selected" : ""}>${f.nombre} (${f.moneda === "USD" ? fmtUSD(f.montoPorCobro || f.monto) : fmtCRC(f.montoPorCobro || f.monto)})</option>`
            )
            .join("")}
        </select>
      </div>
      <button type="submit" class="btn btn-primary">Guardar asociación</button>
    </form>
  `);
}

function mostrarModalPagarFijo(fijoId) {
  const f = (db.config.gastosFijos || []).find((x) => x.id === fijoId);
  if (!f) return;
  const totalCobros = Math.max(1, (f.dias || [15]).length);
  const sugerido = Number(f.montoPorCobro || (Number(f.monto) || 0) / totalCobros) || 0;
  abrirModal(`
    <div class="section-title">
      <span>✓ Pagar ${f.nombre}</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-pagar-fijo" data-id="${f.id}">
      <div class="form-row">
        <label>Monto pagado (${f.moneda}) — ajustalo si el recibo vino distinto</label>
        <input type="number" step="0.01" name="montoPagado" value="${sugerido.toFixed(2)}" required/>
      </div>
      <div class="form-row">
        <label>Fecha de pago</label>
        <input type="date" name="fechaPago" value="${hoyISO()}" required/>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:12px;">
        🔒 <strong>Anti-duplicado automático:</strong> si además pagaste esto por SINPE Móvil, cuando entre el correo de Gmail por ese mismo monto se fusiona solo con este pago y <strong>nunca</strong> te lo rebaja dos veces.
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="submit" class="btn btn-primary">✓ Pagar y descontar de BAC</button>
        <button type="button" class="btn" data-action="fijo-ya-en-saldo" data-id="${f.id}">Ya estaba en mi saldo</button>
      </div>
    </form>
  `);
}

function mostrarModalAjustarTarjeta(ult4) {
  const t = (db.config.tarjetas || []).find((x) => x.ultimos4 === ult4);
  if (!t) return;
  abrirModal(`
    <div class="section-title">
      <span>Ajustar ${t.banco} ••${t.ultimos4}</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-ajustar-tc" data-ult4="${t.ultimos4}">
      <div class="grid-2">
        <div class="form-row">
          <label>Acumulado ciclo abierto (CRC)</label>
          <input type="number" step="0.01" name="baseCRC" value="${t.saldoAbiertoBaseCRC ?? 0}" required/>
        </div>
        <div class="form-row">
          <label>Acumulado ciclo abierto (USD)</label>
          <input type="number" step="0.01" name="baseUSD" value="${t.saldoAbiertoBaseUSD ?? 0}" required/>
        </div>
      </div>
      <div class="form-row">
        <label>Fecha de corte de este saldo base (movimientos posteriores se suman encima)</label>
        <input type="date" name="fechaBase" value="${t.fechaSaldoBase || hoyISO()}" required/>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Día de corte mensual</label>
          <input type="number" min="1" max="31" name="diaCorte" value="${t.diaCorte}" required/>
        </div>
        <div class="form-row">
          <label>Día de pago</label>
          <input type="number" min="1" max="31" name="diaPago" value="${t.diaPago}" required/>
        </div>
      </div>
      <button type="submit" class="btn btn-primary">Guardar cambios</button>
    </form>
  `);
}

function mostrarModalNuevoMovimiento(catPreseleccionada = "") {
  abrirModal(`
    <div class="section-title">
      <span>Agregar movimiento manual</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-nuevo-mov">
      <div class="form-row">
        <label>Comercio o descripción</label>
        <input type="text" name="comercio" placeholder="Ej. Automercado" required/>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Monto</label>
          <input type="number" step="0.01" name="monto" required/>
        </div>
        <div class="form-row">
          <label>Moneda</label>
          <select name="moneda">
            <option value="CRC">CRC (₡)</option>
            <option value="USD">USD (US$)</option>
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Medio / Tarjeta</label>
          <select name="ultimos4">
            ${(db.config.tarjetas || [])
              .map((t) => `<option value="${t.ultimos4}">${t.banco} ••${t.ultimos4}</option>`)
              .join("")}
            <option value="CUENTA-BAC">SINPE / Cuenta BAC</option>
          </select>
        </div>
        <div class="form-row">
          <label>Fecha</label>
          <input type="date" name="fecha" value="${hoyISO()}" required/>
        </div>
      </div>
      <div class="form-row">
        <label>Categoría</label>
        <select name="categoria">
          ${(db.config.categorias || [])
            .map((c) => `<option value="${c}" ${catPreseleccionada === c ? "selected" : ""}>${c}</option>`)
            .join("")}
        </select>
      </div>
      <button type="submit" class="btn btn-primary">Guardar movimiento</button>
    </form>
  `);
}

function mostrarModalTasa0(movimientoOrigen = null) {
  const hoy = hoyISO();
  const ymSugerido = ymDeFecha(hoy);
  abrirModal(`
    <div class="section-title">
      <span>${movimientoOrigen ? "Convertir compra a Tasa 0" : "Nuevo plan a Tasa 0"}</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-tasa0" data-mov-id="${movimientoOrigen?.id || ""}" data-mov-fecha="${movimientoOrigen?.fecha || ""}">
      <div class="form-row">
        <label>Comercio</label>
        <input type="text" name="comercio" value="${movimientoOrigen?.comercio || ""}" required/>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Monto total de la compra</label>
          <input type="number" step="0.01" name="montoTotal" value="${movimientoOrigen?.monto || ""}" required/>
        </div>
        <div class="form-row">
          <label>Moneda</label>
          <select name="moneda">
            <option value="CRC" ${movimientoOrigen?.moneda !== "USD" ? "selected" : ""}>CRC (₡)</option>
            <option value="USD" ${movimientoOrigen?.moneda === "USD" ? "selected" : ""}>USD (US$)</option>
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Número de cuotas</label>
          <input type="number" min="2" max="60" name="numeroCuotas" value="6" required/>
        </div>
        <div class="form-row">
          <label>Tarjeta</label>
          <select name="ultimos4">
            ${(db.config.tarjetas || [])
              .map(
                (t) =>
                  `<option value="${t.ultimos4}" ${movimientoOrigen?.ultimos4 === t.ultimos4 ? "selected" : ""}>${t.banco} ••${t.ultimos4}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>
      <div class="form-row">
        <label>Corte de la primera cuota (AAAA-MM)</label>
        <input type="month" name="primerCorteYM" value="${ymSugerido}" required/>
      </div>
      <button type="submit" class="btn btn-primary">Guardar plan Tasa 0</button>
    </form>
  `);
}

function mostrarModalFijo(fijoExistente = null) {
  abrirModal(`
    <div class="section-title">
      <span>${fijoExistente ? "Editar gasto fijo" : "Nuevo gasto fijo"}</span>
      <button class="btn btn-sm" data-action="cerrar-modal">✕</button>
    </div>
    <form id="form-fijo" data-id="${fijoExistente?.id || ""}">
      <div class="form-row">
        <label>Nombre</label>
        <input type="text" name="nombre" value="${fijoExistente?.nombre || ""}" required/>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Monto total mensual</label>
          <input type="number" step="0.01" name="monto" value="${fijoExistente?.monto || ""}" required/>
        </div>
        <div class="form-row">
          <label>Moneda</label>
          <select name="moneda">
            <option value="CRC" ${fijoExistente?.moneda !== "USD" ? "selected" : ""}>CRC (₡)</option>
            <option value="USD" ${fijoExistente?.moneda === "USD" ? "selected" : ""}>USD (US$)</option>
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>Frecuencia</label>
          <select name="frecuencia">
            <option value="mensual" ${fijoExistente?.frecuencia === "mensual" ? "selected" : ""}>Mensual</option>
            <option value="quincenal" ${fijoExistente?.frecuencia === "quincenal" ? "selected" : ""}>Quincenal (2 cobros/mes)</option>
            <option value="semanal" ${fijoExistente?.frecuencia === "semanal" ? "selected" : ""}>Semanal (4 cobros/mes)</option>
          </select>
        </div>
        <div class="form-row">
          <label>Día(s) del mes (separados por coma)</label>
          <input type="text" name="dias" value="${(fijoExistente?.dias || [15]).join(", ")}" placeholder="Ej. 15 o 7, 14, 21, 28" required/>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-row">
          <label>De dónde sale</label>
          <select name="medioSelect">
            <option value="cuenta" ${fijoExistente?.medio === "cuenta" ? "selected" : ""}>Cuenta BAC</option>
            ${(db.config.tarjetas || [])
              .map(
                (t) =>
                  `<option value="tc:${t.ultimos4}" ${fijoExistente?.medio === "tc" && fijoExistente?.ultimos4 === t.ultimos4 ? "selected" : ""}>Tarjeta ${t.banco} ••${t.ultimos4}</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="form-row">
          <label>Categoría</label>
          <select name="categoria">
            ${(db.config.categorias || [])
              .map(
                (c) =>
                  `<option value="${c}" ${fijoExistente?.categoria === c ? "selected" : ""}>${c}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>
      <div class="form-row">
        <label style="display:flex; align-items:center; gap:8px;">
          <input type="checkbox" name="cuentaEnPresupuesto" style="width:18px; min-height:18px;" ${fijoExistente?.cuentaEnPresupuesto !== false ? "checked" : ""}/>
          Cuenta en el presupuesto de categorías
        </label>
      </div>
      <button type="submit" class="btn btn-primary">Guardar gasto fijo</button>
    </form>
  `);
}

function mostrarModalGestorCategorias() {
  const cats = db.config.categorias || [];
  const filas = cats
    .map((c) => {
      const meta = obtenerMetaCategoria(c, db.config);
      return `
      <div class="mov-row" style="padding:9px 0;">
        <div class="mov-top" style="align-items:center;">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="width:34px; height:34px; border-radius:999px; border:1.5px solid ${meta.color}; display:inline-grid; place-items:center;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${meta.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                ${meta.svg}
              </svg>
            </span>
            <span style="font-weight:700; font-size:14px;">${c}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-sm" data-action="abrir-editar-categoria" data-cat="${c}">Editar</button>
            ${
              cats.length > 1
                ? `<button type="button" class="btn btn-sm btn-danger" data-action="eliminar-categoria" data-cat="${c}">✕</button>`
                : ""
            }
          </div>
        </div>
      </div>`;
    })
    .join("");

  abrirModal(`
    <div class="section-title">
      <span>Categorías (${cats.length})</span>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn btn-sm btn-primary" data-action="abrir-nueva-categoria">+ Nueva</button>
        <button type="button" class="btn btn-sm" data-action="cerrar-modal">✕</button>
      </div>
    </div>
    <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">
      Al renombrar una categoría se actualizan solos tus movimientos, fijos, reglas de correo y el anillo.
    </div>
    <div class="mov-list">${filas}</div>
  `);
}

function mostrarModalEditarCategoria(catActual = "") {
  const esEdicion = Boolean(catActual);
  const meta = esEdicion
    ? obtenerMetaCategoria(catActual, db.config)
    : { color: "#10b981", icono: "estrella" };

  const swatchesHTML = PALETA_COLORES_MONEFY.map(
    (col) => `
      <button
        type="button"
        data-action="elegir-color-cat"
        data-color="${col}"
        style="width:28px; height:28px; border-radius:999px; background:${col}; border:${meta.color.toLowerCase() === col.toLowerCase() ? "3px solid var(--text)" : "2px solid transparent"}; cursor:pointer;"
      ></button>`
  ).join("");

  const iconosHTML = Object.entries(ICONOS_GALERIA)
    .map(
      ([key, info]) => `
      <button
        type="button"
        data-action="elegir-icono-cat"
        data-icono="${key}"
        title="${info.etiqueta}"
        style="padding:8px; border-radius:12px; border:${meta.icono === key ? "2px solid var(--accent)" : "1px solid var(--border)"}; background:${meta.icono === key ? "var(--accent-soft)" : "var(--bg-elevated)"}; color:var(--text); cursor:pointer; display:grid; place-items:center;"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          ${info.svg}
        </svg>
      </button>`
    )
    .join("");

  abrirModal(`
    <div class="section-title">
      <span>${esEdicion ? `Editar "${catActual}"` : "Nueva categoría"}</span>
      <button type="button" class="btn btn-sm" data-action="abrir-gestor-categorias">← Volver</button>
    </div>
    <form id="form-categoria" data-cat-actual="${catActual}">
      <div class="form-row">
        <label>Nombre de la categoría</label>
        <input type="text" name="nombre" value="${catActual}" placeholder="Ej. Entretenimiento" required/>
      </div>
      <div class="form-row">
        <label>Color</label>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          ${swatchesHTML}
          <input type="color" name="color" value="${meta.color}" style="width:38px; height:32px; padding:2px; border-radius:8px; cursor:pointer;"/>
        </div>
      </div>
      <div class="form-row">
        <label>Ícono para el Anillo</label>
        <input type="hidden" name="icono" value="${meta.icono}"/>
        <div style="display:grid; grid-template-columns:repeat(6, 1fr); gap:6px;">
          ${iconosHTML}
        </div>
      </div>
      <button type="submit" class="btn btn-primary">${esEdicion ? "Guardar cambios" : "Crear categoría"}</button>
    </form>
  `);
}

/* ==================== EVENTOS GLOBALES ==================== */
function configurarEventosGlobales() {
  // Navegación barra inferior
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const group = btn.dataset.group;
      state.grupoActivo = group;
      const subs = SUBTABS_POR_GRUPO[group] || [];
      state.vistaActiva = subs.length > 0 ? subs[0].id : group;
      renderizarTodo();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  // Sub-pestañas
  document.getElementById("subtabs-wrap").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-subtab]");
    if (!btn) return;
    state.vistaActiva = btn.dataset.subtab;
    renderizarTodo();
  });

  // Botones cabecera superior
  document.getElementById("btn-que-tarjeta").addEventListener("click", mostrarModalQueTarjetaUso);
  document.getElementById("btn-privacidad").addEventListener("click", alternarPrivacidad);
  document.getElementById("btn-conexion").addEventListener("click", mostrarModalConexion);
  document.getElementById("btn-tema").addEventListener("click", alternarTema);

  document.getElementById("btn-actualizar").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!db.tieneConexionRemota()) {
      mostrarModalConexion();
      return;
    }
    const txtOrig = btn.textContent;
    btn.textContent = "Leyendo...";
    btn.disabled = true;
    try {
      const res = await db.sincronizarConGmail(14);
      mostrarToast(`Gmail actualizado: ${res.nuevos} movimiento(s) nuevo(s)`);
      renderizarTodo();
    } catch (err) {
      mostrarToast(`Error: ${err.message}`);
      actualizarIndicadorSync();
    } finally {
      btn.textContent = txtOrig;
      btn.disabled = false;
    }
  });

  // Cerrar modal tocando afuera
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") cerrarModal();
  });

  // Delegación de clics en toda la app y modales
  document.addEventListener("click", async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    if (action === "cerrar-modal") {
      cerrarModal();
      return;
    }
    if (action === "toggle-privacidad") {
      alternarPrivacidad();
      return;
    }
    if (action === "cambiar-modo-pred") {
      state.modoPrediccion = target.dataset.modo || "esperado";
      localStorage.setItem("monefy_pred_mode", state.modoPrediccion);
      renderizarTodo();
      return;
    }
    if (action === "cambiar-modo-futuro") {
      state.modoEscenarioFuturo = target.dataset.modo || "esperado";
      localStorage.setItem("monefy_fut_mode", state.modoEscenarioFuturo);
      renderizarTodo();
      return;
    }
    if (action === "abrir-saldo") {
      mostrarModalSaldo();
      return;
    }
    if (action === "acreditar-ingreso" || action === "acreditar-ingreso-otro") {
      const tipo = target.dataset.tipo;
      const clave = target.dataset.clave;
      const etiqueta = target.dataset.etiqueta || "Ingreso";
      let montoFinal = Number(target.dataset.monto) || 0;

      if (action === "acreditar-ingreso-otro") {
        const resp = prompt(`Monto exacto depositado de ${etiqueta} (CRC):`, String(montoFinal));
        if (resp === null || isNaN(Number(resp)) || Number(resp) <= 0) return;
        montoFinal = Number(resp);
      }

      // Sumar al saldo base de BAC sin mover fechaActualizacion (para conservar intactos los SINPEs descontados),
      // pero actualizando ultimaConfirmacion para apagar la alerta de saldo desactualizado
      db.config.cuenta = {
        ...(db.config.cuenta || {}),
        saldoCRC: (Number(db.config.cuenta?.saldoCRC) || 0) + montoFinal,
        ultimaConfirmacion: hoyISO()
      };

      if (tipo === "aguinaldo") {
        db.config.ingresos.aguinaldo.recibidoPorAnio = {
          ...(db.config.ingresos.aguinaldo.recibidoPorAnio || {}),
          [clave]: { acreditado: true, monto: montoFinal, fecha: hoyISO() }
        };
      } else if (tipo === "salario") {
        db.config.ingresos.salario.acreditados = {
          ...(db.config.ingresos.salario.acreditados || {}),
          [clave]: { acreditado: true, monto: montoFinal, fecha: hoyISO() }
        };
      }

      await db.guardarConfig(db.config);
      renderizarTodo();
      mostrarToast(`${etiqueta} (+${fmtCRC(montoFinal)}) sumado a tu saldo BAC`);
      return;
    }
    if (action === "abrir-multimoney") {
      mostrarModalMultiMoney();
      return;
    }
    if (action === "ir-a-traslados") {
      state.grupoActivo = "cuentas";
      state.vistaActiva = "traslados";
      renderizarTodo();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (action === "asociar-fijo-mov") {
      const mov = db
        .getLedger(ymDeFecha(target.dataset.fecha))
        .find((x) => x.id === target.dataset.id);
      if (mov) mostrarModalAsociarFijo(mov);
      return;
    }
    if (action === "pasar-a-multimoney") {
      const mov = db
        .getLedger(ymDeFecha(target.dataset.fecha))
        .find((x) => x.id === target.dataset.id);
      if (!mov) return;
      const metaFondo = (db.config.metas || []).find((m) => m.saleDeCuenta);
      let aplicaAMetaId = "";
      if (metaFondo && mov.moneda === "CRC") {
        const cuentaComoMeta = confirm(
          `¿Este envío a MultiMoney cuenta para tu cuota quincenal de "${metaFondo.nombre}"?\n\nAceptar = Sí (no volver a restar esa cuota este mes)\nCancelar = No, es ahorro adicional`
        );
        if (cuentaComoMeta) aplicaAMetaId = metaFondo.id;
      }
      await db.agregarOActualizarMovimiento({
        ...mov,
        tipo: "traslado_multimoney",
        direccionMM: "hacia_mm",
        categoria: "Ahorro MultiMoney",
        aplicaAMetaId,
        requiereRevision: false,
        motivoRevision: ""
      });
      renderizarTodo();
      mostrarToast("Pasado a MultiMoney (descontado de BAC, sumado a tu ahorro)");
      return;
    }
    if (action === "editar-colchon") {
      const actual = db.config.colchon?.montoCRC || 975000;
      const input = prompt("Nuevo monto de colchón mínimo en CRC:", String(actual));
      if (input !== null && !isNaN(Number(input))) {
        db.config.colchon = { ...(db.config.colchon || {}), montoCRC: Number(input) };
        await db.guardarConfig(db.config);
        renderizarTodo();
        mostrarToast("Colchón actualizado");
      }
      return;
    }
    if (action === "forzar-subida-drive") {
      try {
        const form = document.getElementById("form-conexion");
        if (form) {
          db.guardarCredenciales(form.url.value, form.key.value);
        }
        await db._postAppsScript({
          action: "saveConfig",
          config: db.config
        });
        await db.pullDesdeDrive();
        cerrarModal();
        renderizarTodo();
        mostrarToast("Configuración subida y sincronizada con Drive");
      } catch (err) {
        mostrarToast(`Error: ${err.message}`);
      }
      return;
    }
    if (action === "ajustar-tarjeta") {
      mostrarModalAjustarTarjeta(target.dataset.ult4);
      return;
    }
    if (action === "marcar-pagada" || action === "desmarcar-pagada") {
      const ult4 = target.dataset.ult4;
      const ym = target.dataset.ym;
      const pagado = action === "marcar-pagada";
      db.config.tarjetas = (db.config.tarjetas || []).map((t) => {
        if (t.ultimos4 !== ult4) return t;
        return {
          ...t,
          cicloCerradoPagado: pagado,
          ultimoPagoFecha: pagado ? hoyISO() : t.ultimoPagoFecha,
          historialPagos: {
            ...(t.historialPagos || {}),
            [ym]: { pagado, fecha: hoyISO() }
          }
        };
      });
      await db.guardarConfig(db.config);
      renderizarTodo();
      mostrarToast(pagado ? `Tarjeta ••${ult4} marcada como pagada` : `Ciclo ${ym} reabierto`);
      return;
    }
    if (action === "pagar-abierto-anticipado") {
      const ult4 = target.dataset.ult4;
      const t = (db.config.tarjetas || []).find((x) => x.ultimos4 === ult4);
      if (!t) return;
      const abonoCRC = prompt(
        `¿Cuánto abonaste hoy en CRC a ${t.banco} ••${ult4}? (Poné 0 si solo abonaste USD)`,
        "0"
      );
      if (abonoCRC === null) return;
      const abonoUSD = prompt(`¿Cuánto abonaste hoy en USD a ${t.banco} ••${ult4}?`, "0");
      if (abonoUSD === null) return;
      const nCRC = Number(abonoCRC) || 0;
      const nUSD = Number(abonoUSD) || 0;
      if (nCRC > 0 || nUSD > 0) {
        t.saldoAbiertoBaseCRC = Math.max(0, (Number(t.saldoAbiertoBaseCRC) || 0) - nCRC);
        t.saldoAbiertoBaseUSD = Math.max(0, (Number(t.saldoAbiertoBaseUSD) || 0) - nUSD);
        db.config.cuenta.saldoCRC = (Number(db.config.cuenta.saldoCRC) || 0) - nCRC;
        db.config.cuenta.saldoUSD = (Number(db.config.cuenta.saldoUSD) || 0) - nUSD;
        await db.guardarConfig(db.config);
        renderizarTodo();
        mostrarToast("Abono aplicado a tarjeta y cuenta BAC");
      }
      return;
    }
    if (action === "abrir-modal-mov") {
      mostrarModalNuevoMovimiento();
      return;
    }
    if (action === "abrir-modal-mov-cat") {
      mostrarModalNuevoMovimiento(target.dataset.cat || "");
      return;
    }
    if (action === "cambiar-mes-anillo") {
      state.ymAnillo = target.dataset.ym;
      state.anilloCategoriaActiva = "";
      renderizarTodo();
      return;
    }
    if (action === "modo-anillo-fijos") {
      state.anilloModoFijos = target.dataset.fijos;
      localStorage.setItem("monefy_ring_fijos", state.anilloModoFijos);
      state.anilloCategoriaActiva = "";
      renderizarTodo();
      return;
    }
    if (action === "toggle-cat-anillo") {
      const cat = target.dataset.cat || "";
      state.anilloCategoriaActiva = state.anilloCategoriaActiva === cat ? "" : cat;
      renderizarTodo();
      return;
    }
    if (action === "limpiar-cat-anillo") {
      state.anilloCategoriaActiva = "";
      renderizarTodo();
      return;
    }
    if (action === "abrir-gestor-categorias") {
      mostrarModalGestorCategorias();
      return;
    }
    if (action === "abrir-nueva-categoria") {
      mostrarModalEditarCategoria("");
      return;
    }
    if (action === "abrir-editar-categoria") {
      mostrarModalEditarCategoria(target.dataset.cat || "");
      return;
    }
    if (action === "elegir-color-cat") {
      const form = document.getElementById("form-categoria");
      if (form && target.dataset.color) {
        form.color.value = target.dataset.color;
        form.querySelectorAll('[data-action="elegir-color-cat"]').forEach((b) => {
          b.style.border =
            b.dataset.color === target.dataset.color
              ? "3px solid var(--text)"
              : "2px solid transparent";
        });
      }
      return;
    }
    if (action === "elegir-icono-cat") {
      const form = document.getElementById("form-categoria");
      if (form && target.dataset.icono) {
        form.icono.value = target.dataset.icono;
        form.querySelectorAll('[data-action="elegir-icono-cat"]').forEach((b) => {
          const sel = b.dataset.icono === target.dataset.icono;
          b.style.border = sel ? "2px solid var(--accent)" : "1px solid var(--border)";
          b.style.background = sel ? "var(--accent-soft)" : "var(--bg-elevated)";
        });
      }
      return;
    }
    if (action === "eliminar-categoria") {
      const cat = target.dataset.cat;
      if (!cat) return;
      if (!confirm(`¿Eliminar la categoría "${cat}"? Sus movimientos pasarán a otra categoría activa.`)) {
        return;
      }
      await db.eliminarCategoria(cat, "Me");
      if (state.anilloCategoriaActiva === cat) state.anilloCategoriaActiva = "";
      mostrarModalGestorCategorias();
      renderizarTodo();
      mostrarToast(`Categoría "${cat}" eliminada`);
      return;
    }
    if (action === "abrir-modal-tasa0") {
      mostrarModalTasa0();
      return;
    }
    if (action === "convertir-tasa0") {
      const mov = db
        .getLedger(ymDeFecha(target.dataset.fecha))
        .find((x) => x.id === target.dataset.id);
      if (mov) mostrarModalTasa0(mov);
      return;
    }
    if (action === "eliminar-tasa0") {
      const idPlan = target.dataset.id;
      db.config.tasaCero = (db.config.tasaCero || []).filter((p) => p.id !== idPlan);
      await db.guardarConfig(db.config);
      renderizarTodo();
      mostrarToast("Plan Tasa 0 eliminado");
      return;
    }
    if (action === "toggle-reverso") {
      const ym = ymDeFecha(target.dataset.fecha);
      const lista = db.getLedger(ym);
      const mov = lista.find((x) => x.id === target.dataset.id);
      if (mov) {
        await db.agregarOActualizarMovimiento({ ...mov, reversado: !mov.reversado });
        renderizarTodo();
        mostrarToast(mov.reversado ? "Movimiento restaurado" : "Marcado como reversado");
      }
      return;
    }
    if (action === "aprobar-mov") {
      const ym = ymDeFecha(target.dataset.fecha);
      const mov = db.getLedger(ym).find((x) => x.id === target.dataset.id);
      if (mov) {
        if (!mov.ultimos4) {
          mostrarToast("Elegí primero cuál tarjeta se usó");
          return;
        }
        await db.recategorizarMovimientoYGuardarRegla(mov.id, mov.fecha, mov.categoria, true);
        renderizarTodo();
        mostrarToast("Movimiento confirmado y regla guardada");
      }
      return;
    }
    if (action === "eliminar-mov") {
      await db.eliminarMovimiento(target.dataset.id, target.dataset.fecha);
      renderizarTodo();
      mostrarToast("Registro eliminado");
      return;
    }
    if (action === "cambiar-mes-cat") {
      state.ymCategorias = target.dataset.ym;
      renderizarTodo();
      return;
    }
    if (action === "editar-limite-cat") {
      const cat = target.dataset.cat;
      const act = target.dataset.actual || "0";
      const val = prompt(
        `Límite mensual en CRC para "${cat}" (poné 0 para usar el promedio de los últimos 3 meses):`,
        act
      );
      if (val !== null && !isNaN(Number(val))) {
        db.config.limitesCategoria = {
          ...(db.config.limitesCategoria || {}),
          [cat]: Number(val)
        };
        await db.guardarConfig(db.config);
        renderizarTodo();
        mostrarToast(`Presupuesto de ${cat} actualizado`);
      }
      return;
    }
    if (action === "cambiar-mes-cal") {
      state.ymCalendario = target.dataset.ym;
      state.diaCalendario = `${state.ymCalendario}-01`;
      renderizarTodo();
      return;
    }
    if (action === "seleccionar-dia-cal") {
      state.diaCalendario = target.dataset.iso;
      renderizarTodo();
      return;
    }
    if (action === "cambiar-anio") {
      state.anioResumen = Number(target.dataset.anio);
      renderizarTodo();
      return;
    }
    if (action === "registrar-variable-mes") {
      const hoy = hoyISO();
      const ym = ymDeFecha(hoy);
      const varCfg = db.config.ingresos.variables;
      const actual = varCfg.registrosMensuales?.[ym]?.monto ?? varCfg.montoSugerido ?? 100000;
      const montoStr = prompt(`Monto de ${varCfg.nombre} para ${ym} (CRC):`, String(actual));
      if (montoStr === null || isNaN(Number(montoStr))) return;
      const yaEnSaldo = confirm(
        "¿Ese dinero YA está reflejado en tu saldo actual de Cuenta BAC?\n\nAceptar = Sí, ya está en el saldo (no sumar otra vez)\nCancelar = Todavía no ha entrado (sumarlo a la proyección del mes)"
      );
      varCfg.registrosMensuales = {
        ...(varCfg.registrosMensuales || {}),
        [ym]: {
          confirmado: true,
          monto: Number(montoStr),
          moneda: "CRC",
          fecha: hoy,
          incluidoEnSaldoCuenta: yaEnSaldo
        }
      };
      await db.guardarConfig(db.config);
      renderizarTodo();
      mostrarToast("Ingreso variable del mes guardado");
      return;
    }
    if (action === "editar-meta") {
      const m = (db.config.metas || []).find((x) => x.id === target.dataset.id);
      if (!m) return;
      const nuevo = prompt(
        `Nuevo monto por quincena/evento para "${m.nombre}" (${m.moneda}):`,
        String(m.cuotaPorEvento || m.cuotaMensual)
      );
      if (nuevo !== null && !isNaN(Number(nuevo))) {
        const val = Number(nuevo);
        m.cuotaPorEvento = val;
        m.cuotaMensual = (m.dias || [15]).length * val;
        await db.guardarConfig(db.config);
        renderizarTodo();
        mostrarToast("Meta actualizada");
      }
      return;
    }
    if (action === "toggle-presupuesto-fijo") {
      const f = (db.config.gastosFijos || []).find((x) => x.id === target.dataset.id);
      if (f) {
        f.cuentaEnPresupuesto = f.cuentaEnPresupuesto === false;
        await db.guardarConfig(db.config);
        renderizarTodo();
      }
      return;
    }
    if (action === "abrir-pagar-fijo") {
      mostrarModalPagarFijo(target.dataset.id);
      return;
    }
    if (action === "fijo-ya-en-saldo") {
      const f = (db.config.gastosFijos || []).find((x) => x.id === target.dataset.id);
      if (!f) return;
      const ym = ymDeFecha(hoyISO());
      f.pagadosEnSaldoPorMes = {
        ...(f.pagadosEnSaldoPorMes || {}),
        [ym]: (Number(f.pagadosEnSaldoPorMes?.[ym]) || 0) + 1
      };
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast(`${f.nombre} marcado como pagado este mes (sin restar de nuevo)`);
      return;
    }
    if (action === "deshacer-pago-fijo") {
      const f = (db.config.gastosFijos || []).find((x) => x.id === target.dataset.id);
      if (!f) return;
      const ym = ymDeFecha(hoyISO());
      const listaMes = db.getLedger(ym);
      const movBoton = listaMes.find((m) => m.fijoPagadoId === f.id && m.origen === "boton_fijo");
      const movSinpe = listaMes.find((m) => m.fijoPagadoId === f.id && m.origen !== "boton_fijo");
      if (movBoton) {
        await db.eliminarMovimiento(movBoton.id, movBoton.fecha);
      } else if (movSinpe) {
        await db.agregarOActualizarMovimiento({ ...movSinpe, fijoPagadoId: "" });
      } else if ((Number(f.pagadosEnSaldoPorMes?.[ym]) || 0) > 0) {
        f.pagadosEnSaldoPorMes[ym] = Math.max(0, Number(f.pagadosEnSaldoPorMes[ym]) - 1);
        await db.guardarConfig(db.config);
      }
      renderizarTodo();
      mostrarToast(`Pago de ${f.nombre} revertido`);
      return;
    }
    if (action === "abrir-modal-fijo") {
      mostrarModalFijo();
      return;
    }
    if (action === "editar-fijo") {
      const f = (db.config.gastosFijos || []).find((x) => x.id === target.dataset.id);
      if (f) mostrarModalFijo(f);
      return;
    }
    if (action === "eliminar-fijo") {
      if (!confirm("¿Eliminar este gasto fijo?")) return;
      db.config.gastosFijos = (db.config.gastosFijos || []).filter(
        (x) => x.id !== target.dataset.id
      );
      await db.guardarConfig(db.config);
      renderizarTodo();
      mostrarToast("Gasto fijo eliminado");
    }
  });

  // Cambios en inputs/selects delegados
  document.addEventListener("input", (e) => {
    const action = e.target.dataset.action;
    if (action === "filtro-q") {
      state.filtrosMov.q = e.target.value;
      renderizarTodo(true);
    } else if (action === "cambiar-supuesto-futuro") {
      state.gastoVarFuturoCRC = Number(e.target.value) || 0;
      renderizarTodo();
    }
  });

  document.addEventListener("change", async (e) => {
    const action = e.target.dataset.action;
    if (action === "filtro-tarjeta") {
      state.filtrosMov.tarjeta = e.target.value;
      renderizarTodo();
    } else if (action === "filtro-cat") {
      state.filtrosMov.categoria = e.target.value;
      renderizarTodo();
    } else if (action === "filtro-ym") {
      state.filtrosMov.ym = e.target.value;
      renderizarTodo();
    } else if (action === "cambiar-cat-mov") {
      const id = e.target.dataset.id;
      const fecha = e.target.dataset.fecha;
      const nuevaCat = e.target.value;
      await db.recategorizarMovimientoYGuardarRegla(id, fecha, nuevaCat, true);
      renderizarTodo();
      mostrarToast(`Categoría "${nuevaCat}" guardada como regla`);
    } else if (action === "asignar-tarjeta-mov") {
      const id = e.target.dataset.id;
      const fecha = e.target.dataset.fecha;
      const ult4 = e.target.value;
      const mov = db.getLedger(ymDeFecha(fecha)).find((x) => x.id === id);
      if (mov && ult4) {
        await db.agregarOActualizarMovimiento({
          ...mov,
          ultimos4: ult4,
          medio: ult4 === "CUENTA-BAC" ? "cuenta" : "tc",
          tipo: ult4 === "CUENTA-BAC" ? "debito_cuenta" : "compra_tc"
        });
        renderizarTodo();
      }
    }
  });

  // Envíos de formularios
  document.addEventListener("submit", async (e) => {
    const form = e.target;

    if (form.id === "form-conexion") {
      e.preventDefault();
      db.guardarCredenciales(form.url.value, form.key.value);
      try {
        await db.pullDesdeDrive();
        cerrarModal();
        renderizarTodo();
        mostrarToast("Conectado y sincronizado con Google Drive");
      } catch (err) {
        mostrarToast(`Error: ${err.message}`);
        actualizarIndicadorSync();
      }
      return;
    }

    if (form.id === "form-saldo") {
      e.preventDefault();
      const esHoy = form.fecha.value === hoyISO();
      db.config.cuenta = {
        ...(db.config.cuenta || {}),
        saldoCRC: Number(form.saldoCRC.value) || 0,
        saldoUSD: Number(form.saldoUSD.value) || 0,
        fechaActualizacion: form.fecha.value,
        ultimaConfirmacion: form.fecha.value,
        horaActualizacion: esHoy ? horaActualCR() : "23:59",
        incluyeEventosDeFecha: form.incluyeEventosDeFecha.checked
      };
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast("Saldo de cuenta BAC guardado");
      return;
    }

    if (form.id === "form-multimoney") {
      e.preventDefault();
      db.config.multimoney = {
        nombre: "MultiMoney (No tocar)",
        saldoBaseCRC: Number(form.mmCRC.value) || 0,
        saldoBaseUSD: Number(form.mmUSD.value) || 0,
        fechaActualizacion: hoyISO(),
        horaActualizacion: horaActualCR()
      };
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast("Saldos de MultiMoney guardados");
      return;
    }

    if (form.id === "form-asociar-fijo") {
      e.preventDefault();
      const movId = form.dataset.id;
      const movFecha = form.dataset.fecha;
      const fijoId = form.fijoId.value;
      const fijoObj = (db.config.gastosFijos || []).find((f) => f.id === fijoId);
      const mov = db.getLedger(ymDeFecha(movFecha)).find((x) => x.id === movId);
      if (mov) {
        await db.agregarOActualizarMovimiento({
          ...mov,
          fijoPagadoId: fijoId || "",
          categoria: fijoObj ? fijoObj.categoria : mov.categoria,
          requiereRevision: false,
          motivoRevision: ""
        });
      }
      cerrarModal();
      renderizarTodo();
      mostrarToast(fijoId ? "Asociado al gasto fijo (no se restará doble)" : "Asociación quitada");
      return;
    }

    if (form.id === "form-pagar-fijo") {
      e.preventDefault();
      const fijoId = form.dataset.id;
      const f = (db.config.gastosFijos || []).find((x) => x.id === fijoId);
      if (!f) return;
      const monto = Number(form.montoPagado.value) || 0;
      const fecha = form.fechaPago.value || hoyISO();
      const hora = fecha === hoyISO() ? horaActualCR() : "23:59";

      await db.agregarOActualizarMovimiento({
        id: `fijopago-${Date.now()}`,
        fecha,
        hora,
        ultimos4: "CUENTA-BAC",
        medio: "cuenta",
        comercio: `Pago fijo: ${f.nombre}`,
        monto,
        moneda: f.moneda || "CRC",
        categoria: f.categoria || "Hogar y servicios",
        tipo: "debito_cuenta",
        fijoPagadoId: f.id,
        reversado: false,
        requiereRevision: false,
        origen: "boton_fijo"
      });

      db.config.cuenta = {
        ...(db.config.cuenta || {}),
        ultimaConfirmacion: hoyISO()
      };
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast(`${f.nombre} pagado y descontado de BAC`);
      return;
    }

    if (form.id === "form-ajustar-tc") {
      e.preventDefault();
      const ult4 = form.dataset.ult4;
      db.config.tarjetas = (db.config.tarjetas || []).map((t) => {
        if (t.ultimos4 !== ult4) return t;
        return {
          ...t,
          saldoAbiertoBaseCRC: Number(form.baseCRC.value) || 0,
          saldoAbiertoBaseUSD: Number(form.baseUSD.value) || 0,
          fechaSaldoBase: form.fechaBase.value,
          diaCorte: Number(form.diaCorte.value) || 9,
          diaPago: Number(form.diaPago.value) || 4
        };
      });
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast(`Tarjeta ••${ult4} actualizada`);
      return;
    }

    if (form.id === "form-nuevo-mov") {
      e.preventDefault();
      const ult4 = form.ultimos4.value;
      const comercio = form.comercio.value.trim();
      const categoria = form.categoria.value;
      const mov = {
        id: `manual-${Date.now()}`,
        fecha: form.fecha.value,
        hora: new Date().toTimeString().slice(0, 5),
        ultimos4: ult4,
        medio: ult4 === "CUENTA-BAC" ? "cuenta" : "tc",
        comercio,
        monto: Number(form.monto.value) || 0,
        moneda: form.moneda.value,
        categoria,
        tipo: ult4 === "CUENTA-BAC" ? "debito_cuenta" : "compra_tc",
        reversado: false,
        requiereRevision: false,
        origen: "manual"
      };
      await db.agregarOActualizarMovimiento(mov);
      await db.recategorizarMovimientoYGuardarRegla(mov.id, mov.fecha, categoria, true);
      cerrarModal();
      renderizarTodo();
      mostrarToast("Movimiento guardado");
      return;
    }

    if (form.id === "form-tasa0") {
      e.preventDefault();
      const idPlan = `t0-${Date.now()}`;
      const nuevoPlan = {
        id: idPlan,
        comercio: form.comercio.value.trim(),
        montoTotal: Number(form.montoTotal.value) || 0,
        moneda: form.moneda.value,
        numeroCuotas: Number(form.numeroCuotas.value) || 6,
        ultimos4: form.ultimos4.value,
        primerCorteYM: form.primerCorteYM.value
      };
      db.config.tasaCero = [...(db.config.tasaCero || []), nuevoPlan];
      await db.guardarConfig(db.config);

      // Si vino de un movimiento existente, marcarlo con tasa0Id para no contarlo como gasto diario
      const movId = form.dataset.movId;
      const movFecha = form.dataset.movFecha;
      if (movId && movFecha) {
        const mov = db.getLedger(ymDeFecha(movFecha)).find((x) => x.id === movId);
        if (mov) {
          await db.agregarOActualizarMovimiento({
            ...mov,
            tasa0Id: idPlan,
            requiereRevision: false
          });
        }
      }
      cerrarModal();
      renderizarTodo();
      mostrarToast("Plan a Tasa 0 registrado");
      return;
    }

    if (form.id === "form-fijo") {
      e.preventDefault();
      const idExistente = form.dataset.id;
      const dias = form.dias.value
        .split(",")
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => !isNaN(n) && n >= 1 && n <= 31);
      const diasFinal = dias.length > 0 ? dias : [15];
      const montoTotal = Number(form.monto.value) || 0;
      const medioRaw = form.medioSelect.value;
      const esTC = medioRaw.startsWith("tc:");

      const item = {
        id: idExistente || `fijo-${Date.now()}`,
        nombre: form.nombre.value.trim(),
        monto: montoTotal,
        montoPorCobro: montoTotal / diasFinal.length,
        moneda: form.moneda.value,
        frecuencia: form.frecuencia.value,
        dias: diasFinal,
        medio: esTC ? "tc" : "cuenta",
        ultimos4: esTC ? medioRaw.slice(3) : "",
        categoria: form.categoria.value,
        cuentaEnPresupuesto: form.cuentaEnPresupuesto.checked
      };

      const actuales = db.config.gastosFijos || [];
      if (idExistente) {
        db.config.gastosFijos = actuales.map((x) => (x.id === idExistente ? item : x));
      } else {
        db.config.gastosFijos = [...actuales, item];
      }
      await db.guardarConfig(db.config);
      cerrarModal();
      renderizarTodo();
      mostrarToast("Gasto fijo guardado");
      return;
    }

    if (form.id === "form-traslado") {
      e.preventDefault();
      const subtipo = form.subtipo.value;
      const montoBase = Number(form.montoBase.value) || 0;
      const tc = Number(form.tc.value) || 515;
      const metaFondo = (db.config.metas || []).find((m) => m.saleDeCuenta);
      const horaReg = form.fecha.value === hoyISO() ? horaActualCR() : "12:00";

      let registro = {
        id: `tras-${Date.now()}`,
        fecha: form.fecha.value,
        hora: horaReg,
        comercio: form.nota.value.trim() || "Traslado entre cuentas propias",
        tipo: "traslado",
        reversado: false
      };

      if (subtipo === "ahorro_mm_crc" || subtipo === "ahorro_mm_usd") {
        const mon = subtipo === "ahorro_mm_usd" ? "USD" : "CRC";
        registro = {
          ...registro,
          tipo: "traslado_multimoney",
          direccionMM: "hacia_mm",
          comercio: form.nota.value.trim() || `Ahorro hacia MultiMoney (${mon})`,
          monto: montoBase,
          moneda: mon,
          categoria: "Ahorro MultiMoney",
          aplicaAMetaId:
            mon === "CRC" && form.aplicaAMeta?.checked && metaFondo ? metaFondo.id : ""
        };
      } else if (subtipo === "retiro_mm_crc" || subtipo === "retiro_mm_usd") {
        const mon = subtipo === "retiro_mm_usd" ? "USD" : "CRC";
        registro = {
          ...registro,
          tipo: "traslado_multimoney",
          direccionMM: "desde_mm",
          comercio: form.nota.value.trim() || `Retiro desde MultiMoney hacia BAC (${mon})`,
          monto: montoBase,
          moneda: mon,
          categoria: "Retiro MultiMoney"
        };
      } else if (subtipo === "compra_usd") {
        registro = {
          ...registro,
          comercio: form.nota.value.trim() || "Compra USD desde BAC Colones",
          origenMoneda: "CRC",
          montoOrigen: montoBase * tc,
          destinoMoneda: "USD",
          montoDestino: montoBase,
          monto: montoBase,
          moneda: "USD"
        };
      } else if (subtipo === "venta_usd") {
        registro = {
          ...registro,
          comercio: form.nota.value.trim() || "Venta USD hacia BAC Colones",
          origenMoneda: "USD",
          montoOrigen: montoBase,
          destinoMoneda: "CRC",
          montoDestino: montoBase * tc,
          monto: montoBase,
          moneda: "USD"
        };
      } else {
        registro = {
          ...registro,
          monto: montoBase,
          moneda: "CRC"
        };
      }

      await db.agregarOActualizarMovimiento(registro);
      form.reset();
      form.fecha.value = hoyISO();
      form.tc.value = tc.toFixed(2);
      renderizarTodo();
      mostrarToast("Operación guardada (actualiza saldos sin contar como gasto)");
      return;
    }

    if (form.id === "form-categoria") {
      e.preventDefault();
      const catActual = form.dataset.catActual || "";
      const nuevoNombre = form.nombre.value.trim();
      const color = form.color.value || "#10b981";
      const icono = form.icono.value || "estrella";
      if (!nuevoNombre) return;

      if (catActual) {
        await db.renombrarOEditarCategoria(catActual, { nuevoNombre, color, icono });
        if (state.anilloCategoriaActiva === catActual) {
          state.anilloCategoriaActiva = nuevoNombre;
        }
        mostrarToast(`Categoría actualizada a "${nuevoNombre}"`);
      } else {
        await db.agregarCategoria(nuevoNombre, color, icono, false);
        mostrarToast(`Categoría "${nuevoNombre}" creada`);
      }
      mostrarModalGestorCategorias();
      renderizarTodo();
    }
  });
}

iniciarApp();
