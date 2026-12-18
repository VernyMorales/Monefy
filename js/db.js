/**
 * MONEFY — Capa de Base de Datos ("config/main" y "ledger/AAAA-MM")
 *
 * - Los datos viven fuera del HTML: se cargan de la base local/remota (Google Drive vía Apps Script).
 * - Las credenciales (/exec URL y clave secreta) se guardan únicamente en localStorage del dispositivo.
 * - Usa Content-Type: text/plain;charset=utf-8 en POST para evitar bloqueos CORS preflight en Apps Script.
 */

import { diferenciaDias, normalizarPatron, ymDeFecha } from "./format.js";

const STORAGE_PREFIX = "monefy_db_v1:";
const KEY_CONFIG = `${STORAGE_PREFIX}config/main`;
const KEY_LEDGER_PREFIX = `${STORAGE_PREFIX}ledger/`;
const KEY_CREDS = `${STORAGE_PREFIX}creds`;
const KEY_SYNC_META = `${STORAGE_PREFIX}sync_meta`;

export const CATEGORIAS_MONEFY_V2 = [
  "Eating out",
  "Home-Food",
  "Uber Eats",
  "Gasoline",
  "Uber",
  "Car",
  "Apartamento",
  "Baggy",
  "Me",
  "Gifts",
  "Health",
  "Entretenimiento",
  "Haircut",
  "Phone",
  "Vacaciones"
];

const MAPA_CATEGORIAS_V1_A_V2 = {
  "Comida y súper": "Home-Food",
  "Restaurantes y salidas": "Eating out",
  "Transporte": "Gasoline",
  "Salud": "Health",
  "Hogar y servicios": "Apartamento",
  "Compras y ropa": "Me",
  "Suscripciones y seguros": "Phone",
  "Entretenimiento": "Entretenimiento",
  "Padel": "Entretenimiento",
  "Viajes": "Vacaciones",
  "Otros": "Me"
};

const REGLAS_MONEFY_V2 = {
  "AUTOMERCADO": "Home-Food",
  "AUTO MERCADO": "Home-Food",
  "MAS X MENOS": "Home-Food",
  "MASXMENOS": "Home-Food",
  "WALMART": "Home-Food",
  "PRICESMART": "Home-Food",
  "PALI": "Home-Food",
  "MAXI PALI": "Home-Food",
  "FRESH MARKET": "Home-Food",
  "AMPM": "Home-Food",
  "VINDI": "Home-Food",
  "UBER EATS": "Uber Eats",
  "UBER *EATS": "Uber Eats",
  "PEDIDOSYA": "Uber Eats",
  "STARBUCKS": "Eating out",
  "MCDONALDS": "Eating out",
  "KFC": "Eating out",
  "SUBWAY": "Eating out",
  "SPOON": "Eating out",
  "UBER": "Uber",
  "DIDI": "Uber",
  "DELTA": "Gasoline",
  "UNO ": "Gasoline",
  "PUMA ENERGY": "Gasoline",
  "SERVICENTRO": "Gasoline",
  "COMPASS": "Car",
  "QUICK PASS": "Car",
  "DEKRA": "Car",
  "FISCHEL": "Health",
  "LA BOMBA": "Health",
  "SUCRE": "Health",
  "FARMACIA": "Health",
  "VETERINARIA": "Baggy",
  "LA VETE": "Baggy",
  "SPOTIFY": "Phone",
  "GOOGLE": "Phone",
  "KOLBI": "Phone",
  "LIBERTY": "Phone",
  "CLARO": "Phone",
  "CNFL": "Apartamento",
  "ESPH": "Apartamento",
  "AYA": "Apartamento",
  "EPA": "Apartamento",
  "PEQUENO MUNDO": "Apartamento",
  "ZARA": "Me",
  "NIKE": "Me",
  "ADIDAS": "Me",
  "AMAZON": "Me",
  "HUGO BOSS": "Me",
  "PADEL": "Entretenimiento",
  "CINEPOLIS": "Entretenimiento",
  "CINEMARK": "Entretenimiento",
  "STEAM": "Entretenimiento",
  "PLAYSTATION": "Entretenimiento",
  "AIRBNB": "Vacaciones",
  "BOOKING": "Vacaciones",
  "COPA AIR": "Vacaciones",
  "AVIANCA": "Vacaciones"
};

export class MonefyDB {
  constructor() {
    this.config = null;
    this.ledgers = {}; // { "2026-12": [...] }
    this.creds = this._leerCreds();
    this.syncMeta = this._leerSyncMeta();
  }

  _leerCreds() {
    try {
      return JSON.parse(localStorage.getItem(KEY_CREDS) || "null") || { url: "", key: "" };
    } catch {
      return { url: "", key: "" };
    }
  }

  _leerSyncMeta() {
    try {
      return JSON.parse(localStorage.getItem(KEY_SYNC_META) || "null") || {
        ultimaSync: null,
        estado: "local",
        ultimoError: ""
      };
    } catch {
      return { ultimaSync: null, estado: "local", ultimoError: "" };
    }
  }

  guardarCredenciales(url, key) {
    this.creds = { url: String(url || "").trim(), key: String(key || "").trim() };
    localStorage.setItem(KEY_CREDS, JSON.stringify(this.creds));
  }

  tieneConexionRemota() {
    return Boolean(this.creds.url && this.creds.key);
  }

  async inicializar() {
    // 1. Cargar semilla externa: primero intenta private-config.json (solo existe en tu PC local, ignorado en Git)
    //    y si no existe (en GitHub Pages), carga seed.json vacío hasta que conectes tu Google Drive.
    const rawConfig = localStorage.getItem(KEY_CONFIG);
    if (rawConfig) {
      this.config = JSON.parse(rawConfig);
      this._cargarLedgersLocales();
    } else {
      let seed = null;
      try {
        const privResp = await fetch("./data/private-config.json");
        if (privResp.ok) seed = await privResp.json();
      } catch {}
      if (!seed) {
        const resp = await fetch("./data/seed.json");
        seed = await resp.json();
      }
      this.config = seed["config/main"];
      this.ledgers = seed.ledger || {};
      this._persistirConfigLocal();
      Object.keys(this.ledgers).forEach((ym) => this._persistirLedgerLocal(ym));
    }

    // 2. Actualizar tipo de cambio de venta del día (Ministerio de Hacienda / BCCR)
    this.actualizarTipoCambioPublico().catch(() => {});

    // 3. Si ya hay URL /exec configurada, traer estado más reciente de Drive
    if (this.tieneConexionRemota()) {
      try {
        await this.pullDesdeDrive();
      } catch (err) {
        this._guardarMeta({ estado: "error", ultimoError: err.message });
      }
    }

    // 4. Asegurar migración automática al esquema de categorías originales de Monefy (v2)
    await this._migrarEsquemaCategoriasV2();
  }

  _cargarLedgersLocales() {
    this.ledgers = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY_LEDGER_PREFIX)) {
        const ym = k.slice(KEY_LEDGER_PREFIX.length);
        try {
          this.ledgers[ym] = JSON.parse(localStorage.getItem(k) || "[]");
        } catch {
          this.ledgers[ym] = [];
        }
      }
    }
  }

  _persistirConfigLocal() {
    localStorage.setItem(KEY_CONFIG, JSON.stringify(this.config));
  }

  _persistirLedgerLocal(ym) {
    localStorage.setItem(`${KEY_LEDGER_PREFIX}${ym}`, JSON.stringify(this.ledgers[ym] || []));
  }

  _guardarMeta(parcial) {
    this.syncMeta = { ...this.syncMeta, ...parcial };
    localStorage.setItem(KEY_SYNC_META, JSON.stringify(this.syncMeta));
  }

  getLedger(ym) {
    if (!this.ledgers[ym]) {
      this.ledgers[ym] = [];
    }
    return this.ledgers[ym];
  }

  getTodosMovimientos() {
    const todos = [];
    Object.keys(this.ledgers)
      .sort()
      .reverse()
      .forEach((ym) => {
        (this.ledgers[ym] || []).forEach((m) => todos.push(m));
      });
    return todos.sort((a, b) =>
      `${b.fecha} ${b.hora || "00:00"}`.localeCompare(`${a.fecha} ${a.hora || "00:00"}`)
    );
  }

  async guardarConfig(nuevaConfig) {
    this.config = nuevaConfig;
    this._persistirConfigLocal();
    if (this.tieneConexionRemota()) {
      await this._postAppsScript({
        action: "saveConfig",
        config: this.config,
        estado: { config: this.config, ledgers: this.ledgers }
      });
    }
  }

  async guardarLedger(ym, items) {
    this.ledgers[ym] = items;
    this._persistirLedgerLocal(ym);
    if (this.tieneConexionRemota()) {
      await this._postAppsScript({
        action: "saveLedger",
        ym,
        items,
        estado: { config: this.config, ledgers: this.ledgers }
      });
    }
  }

  async agregarOActualizarMovimiento(mov) {
    const ym = ymDeFecha(mov.fecha);
    const lista = [...this.getLedger(ym)];
    const idx = lista.findIndex((x) => x.id === mov.id);
    if (idx >= 0) {
      lista[idx] = { ...lista[idx], ...mov };
    } else {
      lista.unshift(mov);
    }
    const listaConciliada = this._conciliarListaFijosYSinpe(lista);
    listaConciliada.sort((a, b) =>
      `${b.fecha} ${b.hora || "00:00"}`.localeCompare(`${a.fecha} ${a.hora || "00:00"}`)
    );
    await this.guardarLedger(ym, listaConciliada);
  }

  /**
   * Evita cobros dobles cuando el usuario toca "✓ Pagar" en un gasto fijo y además
   * entra (antes o después) el correo de SINPE Móvil por el mismo monto (±2 días).
   * Conserva el ID del correo de Gmail para que el cron nocturno tampoco lo vuelva a insertar.
   */
  _conciliarListaFijosYSinpe(lista) {
    const items = [...(lista || [])];
    const botonesFijo = items.filter(
      (x) => x.origen === "boton_fijo" && x.fijoPagadoId && !x.reversado && !x.conciliadoAutomatico
    );
    if (botonesFijo.length === 0) return items;

    const idsEliminar = new Set();

    for (const bf of botonesFijo) {
      const candidatoSinpe = items.find(
        (s) =>
          s.id !== bf.id &&
          !idsEliminar.has(s.id) &&
          s.origen === "gmail" &&
          (s.esSinpe || s.medio === "cuenta") &&
          !s.fijoPagadoId &&
          !s.reversado &&
          s.tipo !== "traslado" &&
          s.tipo !== "traslado_multimoney" &&
          (s.moneda || "CRC") === (bf.moneda || "CRC") &&
          Math.abs((Number(s.monto) || 0) - (Number(bf.monto) || 0)) <= 50 &&
          Math.abs(diferenciaDias(s.fecha, bf.fecha)) <= 2
      );

      if (candidatoSinpe) {
        // Fusionar sobre el movimiento de Gmail (conservando s.id para deduplicar contra Gmail)
        const idxSinpe = items.findIndex((x) => x.id === candidatoSinpe.id);
        if (idxSinpe >= 0) {
          items[idxSinpe] = {
            ...candidatoSinpe,
            comercio: `${bf.comercio} · ${candidatoSinpe.comercio}`,
            categoria: bf.categoria || candidatoSinpe.categoria,
            fijoPagadoId: bf.fijoPagadoId,
            conciliadoAutomatico: true,
            requiereRevision: false,
            motivoRevision: ""
          };
          idsEliminar.add(bf.id);
        }
      }
    }

    return idsEliminar.size > 0 ? items.filter((x) => !idsEliminar.has(x.id)) : items;
  }

  async _conciliarTodosLosLedgersYGuardar() {
    for (const [ym, items] of Object.entries(this.ledgers)) {
      const normalizada = (items || []).map((m) => this._normalizarCategoriaItem(m));
      const conciliada = this._conciliarListaFijosYSinpe(normalizada);
      const huboCambioCat = normalizada.some((m, idx) => m.categoria !== items[idx]?.categoria);
      if (conciliada.length !== items.length || huboCambioCat) {
        await this.guardarLedger(ym, conciliada);
      }
    }
  }

  _normalizarCategoriaItem(m) {
    if (!m || m.tipo === "traslado" || m.tipo === "traslado_multimoney") return m;
    const listaConfig =
      Array.isArray(this.config?.categorias) && this.config.categorias.length > 0
        ? this.config.categorias
        : CATEGORIAS_MONEFY_V2;
    const catsValidas = new Set(listaConfig);
    if (catsValidas.has(m.categoria)) return m;

    const porRegla = this.categorizarSegunReglas(m.comercio || "");
    if (porRegla && catsValidas.has(porRegla)) {
      return { ...m, categoria: porRegla };
    }
    const comNorm = normalizarPatron(m.comercio || "");
    if (comNorm.includes("UBER EATS") || comNorm.includes("PEDIDOSYA")) {
      return { ...m, categoria: catsValidas.has("Uber Eats") ? "Uber Eats" : listaConfig[0] };
    }
    if (comNorm.includes("UBER") || comNorm.includes("DIDI")) {
      return { ...m, categoria: catsValidas.has("Uber") ? "Uber" : listaConfig[0] };
    }
    if (comNorm.includes("BAGGY")) {
      return { ...m, categoria: catsValidas.has("Baggy") ? "Baggy" : listaConfig[0] };
    }
    if (comNorm.includes("PELO") || comNorm.includes("BARBER")) {
      return { ...m, categoria: catsValidas.has("Haircut") ? "Haircut" : listaConfig[0] };
    }
    const mapeada = MAPA_CATEGORIAS_V1_A_V2[m.categoria];
    return {
      ...m,
      categoria: mapeada && catsValidas.has(mapeada) ? mapeada : catsValidas.has("Me") ? "Me" : listaConfig[0]
    };
  }

  async _migrarEsquemaCategoriasV2() {
    if (!this.config) return;
    const ver = Number(this.config.esquemaCategoriasVersion) || 1;
    if (ver >= 3) return;

    if (ver === 2) {
      // Migración rápida v2 -> v3: renombrar Padel -> Entretenimiento respetando cualquier personalización
      this.config.esquemaCategoriasVersion = 3;
      if ((this.config.categorias || []).includes("Padel")) {
        await this.renombrarOEditarCategoria("Padel", {
          nuevoNombre: "Entretenimiento",
          color: "#22c55e",
          icono: "entretenimiento"
        });
      } else {
        await this.guardarConfig(this.config);
      }
      return;
    }

    this.config.categorias = [...CATEGORIAS_MONEFY_V2];
    this.config.reglasCategoria = {
      ...REGLAS_MONEFY_V2,
      ...Object.fromEntries(
        Object.entries(this.config.reglasCategoria || {}).map(([pat, cat]) => [
          pat,
          CATEGORIAS_MONEFY_V2.includes(cat) ? cat : MAPA_CATEGORIAS_V1_A_V2[cat] || "Me"
        ])
      ),
      ...REGLAS_MONEFY_V2
    };

    // Migrar gastos fijos a sus categorías originales exactas
    this.config.gastosFijos = (this.config.gastosFijos || []).map((f) => {
      const n = normalizarPatron(`${f.id || ""} ${f.nombre || ""}`);
      let nuevaCat = f.categoria;
      if (n.includes("BAGGY") || n.includes("MASCOTA")) nuevaCat = "Baggy";
      else if (n.includes("PELO") || n.includes("HAIRCUT")) nuevaCat = "Haircut";
      else if (n.includes("CARRO") || n.includes("MAZDA")) nuevaCat = "Car";
      else if (n.includes("CELULAR") || n.includes("SPOTIFY") || n.includes("GOOGLE")) nuevaCat = "Phone";
      else if (
        n.includes("ALQUILER") ||
        n.includes("LIMPIEZA") ||
        n.includes("MANTENIMIENTO") ||
        n.includes("LUZ") ||
        n.includes("AGUA")
      ) {
        nuevaCat = "Apartamento";
      } else if (!CATEGORIAS_MONEFY_V2.includes(nuevaCat)) {
        nuevaCat = MAPA_CATEGORIAS_V1_A_V2[nuevaCat] || "Apartamento";
      }
      return { ...f, categoria: nuevaCat };
    });

    const nuevosLimites = {};
    Object.entries(this.config.limitesCategoria || {}).forEach(([k, val]) => {
      const dest = CATEGORIAS_MONEFY_V2.includes(k) ? k : MAPA_CATEGORIAS_V1_A_V2[k];
      if (dest && Number(val) > 0) nuevosLimites[dest] = Number(val);
    });
    this.config.limitesCategoria = nuevosLimites;
    this.config.esquemaCategoriasVersion = 3;

    await this.guardarConfig(this.config);
    await this._conciliarTodosLosLedgersYGuardar();
  }

  /**
   * Crea una nueva categoría en config/main con su color e ícono para el Anillo.
   */
  async agregarCategoria(nombre, color = "#10b981", icono = "estrella", ponerEnAnillo = false) {
    const limpio = String(nombre || "").trim();
    if (!limpio) return;
    const actuales = this.config.categorias || [];
    if (!actuales.includes(limpio)) {
      this.config.categorias = [...actuales, limpio];
    }
    this.config.categoriasMeta = {
      ...(this.config.categoriasMeta || {}),
      [limpio]: { color, icono }
    };
    if (ponerEnAnillo && Array.isArray(this.config.anilloSlots)) {
      this.config.anilloSlots[this.config.anilloSlots.length - 1] = limpio;
    }
    await this.guardarConfig(this.config);
  }

  /**
   * Renombra una categoría y/o cambia su color e ícono, actualizando automáticamente
   * todos los movimientos históricos, gastos fijos, reglas de comercios, límites y el anillo.
   */
  async renombrarOEditarCategoria(nombreActual, { nuevoNombre, color, icono }) {
    const dest = String(nuevoNombre || nombreActual).trim();
    if (!dest) return;

    const cambioNombre = dest !== nombreActual;
    if (cambioNombre) {
      // Si ya existía dest, fusiona; si no, reemplaza en la misma posición
      const lista = this.config.categorias || [];
      if (lista.includes(dest)) {
        this.config.categorias = lista.filter((c) => c !== nombreActual);
      } else {
        this.config.categorias = lista.map((c) => (c === nombreActual ? dest : c));
      }

      if (Array.isArray(this.config.anilloSlots)) {
        this.config.anilloSlots = this.config.anilloSlots.map((c) =>
          c === nombreActual ? dest : c
        );
      }

      // Actualizar fijos
      this.config.gastosFijos = (this.config.gastosFijos || []).map((f) =>
        f.categoria === nombreActual ? { ...f, categoria: dest } : f
      );

      // Actualizar reglas de comercios
      const nuevasReglas = {};
      Object.entries(this.config.reglasCategoria || {}).forEach(([pat, cat]) => {
        nuevasReglas[pat] = cat === nombreActual ? dest : cat;
      });
      this.config.reglasCategoria = nuevasReglas;

      // Actualizar límites
      if (this.config.limitesCategoria?.[nombreActual] !== undefined) {
        const valAnt = this.config.limitesCategoria[nombreActual];
        delete this.config.limitesCategoria[nombreActual];
        if (!this.config.limitesCategoria[dest]) {
          this.config.limitesCategoria[dest] = valAnt;
        }
      }

      // Actualizar todos los ledgers
      for (const [ym, items] of Object.entries(this.ledgers)) {
        let tocoMes = false;
        const nuevosItems = (items || []).map((m) => {
          if (m.categoria === nombreActual) {
            tocoMes = true;
            return { ...m, categoria: dest };
          }
          return m;
        });
        if (tocoMes) {
          await this.guardarLedger(ym, nuevosItems);
        }
      }
    }

    const metaPrev = this.config.categoriasMeta?.[nombreActual] || {};
    if (cambioNombre && this.config.categoriasMeta?.[nombreActual]) {
      delete this.config.categoriasMeta[nombreActual];
    }
    this.config.categoriasMeta = {
      ...(this.config.categoriasMeta || {}),
      [dest]: {
        color: color || metaPrev.color || "#10b981",
        icono: icono || metaPrev.icono || ""
      }
    };

    await this.guardarConfig(this.config);
  }

  /**
   * Elimina una categoría reasignando sus movimientos y fijos a una categoría de respaldo.
   */
  async eliminarCategoria(nombreEliminar, categoriaRespaldo = "Me") {
    const actuales = this.config.categorias || [];
    if (actuales.length <= 1) return;
    const respaldo =
      actuales.find((c) => c !== nombreEliminar && c === categoriaRespaldo) ||
      actuales.find((c) => c !== nombreEliminar);

    await this.renombrarOEditarCategoria(nombreEliminar, { nuevoNombre: respaldo });
    this.config.categorias = (this.config.categorias || []).filter((c) => c !== nombreEliminar);
    if (this.config.categoriasMeta?.[nombreEliminar]) {
      delete this.config.categoriasMeta[nombreEliminar];
    }
    await this.guardarConfig(this.config);
  }

  async eliminarMovimiento(id, fecha) {
    const ym = ymDeFecha(fecha);
    const lista = this.getLedger(ym).filter((x) => x.id !== id);
    await this.guardarLedger(ym, lista);
  }

  /**
   * Cambia la categoría de un movimiento Y guarda la regla del comercio en config/main
   * para categorizar futuros movimientos iguales automáticamente.
   */
  async recategorizarMovimientoYGuardarRegla(movId, fecha, nuevaCategoria, guardarRegla = true) {
    const ym = ymDeFecha(fecha);
    const lista = [...this.getLedger(ym)];
    const idx = lista.findIndex((x) => x.id === movId);
    if (idx < 0) return;

    const comercio = lista[idx].comercio || "";
    lista[idx] = {
      ...lista[idx],
      categoria: nuevaCategoria,
      requiereRevision: false,
      motivoRevision: ""
    };

      // También actualiza otros movimientos del mismo comercio si estaban en categoría por defecto
      const patron = extraerPatronLimpio(comercio);
      if (guardarRegla && patron) {
        this.config.reglasCategoria = {
          ...(this.config.reglasCategoria || {}),
          [patron]: nuevaCategoria
        };
        Object.keys(this.ledgers).forEach((mesKey) => {
          let cambioEnMes = false;
          this.ledgers[mesKey] = (this.ledgers[mesKey] || []).map((item) => {
            if (
              item.id !== movId &&
              (item.categoria === "Otros" || item.requiereRevision) &&
              normalizarPatron(item.comercio).includes(patron)
            ) {
              cambioEnMes = true;
              return { ...item, categoria: nuevaCategoria };
            }
            return item;
          });
          if (cambioEnMes) this._persistirLedgerLocal(mesKey);
        });
        await this.guardarConfig(this.config);
      }

    await this.guardarLedger(ym, lista);
  }

  categorizarSegunReglas(comercio) {
    const norm = normalizarPatron(comercio);
    const reglas = this.config?.reglasCategoria || {};
    for (const [patron, cat] of Object.entries(reglas)) {
      const p = normalizarPatron(patron);
      if (p && norm.includes(p)) return cat;
    }
    return "";
  }

  /**
   * Consulta el tipo de cambio oficial de venta del día (BCCR vía API pública de Hacienda CR)
   */
  async actualizarTipoCambioPublico() {
    const resp = await fetch("https://api.hacienda.go.cr/fe/ex");
    if (!resp.ok) return null;
    const data = await resp.json();
    const venta = Number(data?.venta?.valor);
    if (venta && venta > 300 && venta < 1000) {
      this.config.tipoCambio = {
        venta,
        compra: Number(data?.compra?.valor) || venta - 8,
        actualizadoEn: new Date().toISOString().slice(0, 10)
      };
      this._persistirConfigLocal();
      return venta;
    }
    return null;
  }

  /**
   * Trae config/main y ledgers desde Google Drive vía Apps Script (sin leer Gmail)
   */
  async pullDesdeDrive() {
    if (!this.tieneConexionRemota()) return null;
    const sep = this.creds.url.includes("?") ? "&" : "?";
    const url = `${this.creds.url}${sep}key=${encodeURIComponent(this.creds.key)}&action=pull`;
    const resp = await fetch(url, { method: "GET", redirect: "follow" });
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || "Error al conectar con Apps Script");

    // 1. Primero integrar todos los ledgers que ya existan en Drive (para no pisar lo recolectado por el cron)
    if (data.ledgers && typeof data.ledgers === "object") {
      Object.entries(data.ledgers).forEach(([ym, items]) => {
        if (Array.isArray(items)) {
          this.ledgers[ym] = items;
          this._persistirLedgerLocal(ym);
        }
      });
      await this._conciliarTodosLosLedgersYGuardar();
    }

    // 2. Cargar config/main desde Drive; si aún no existe en Drive y esta instancia tiene datos reales, subir SOLO config/main
    if (data.config && Array.isArray(data.config.tarjetas) && data.config.tarjetas.length > 0) {
      this.config = data.config;
      this._persistirConfigLocal();
    } else if (!data.config && Array.isArray(this.config?.tarjetas) && this.config.tarjetas.length > 0) {
      await this._postAppsScript({
        action: "saveConfig",
        config: this.config
      });
    }

    // Si el Apps Script viejo respondió { ok: true, movimientos: [...] } directamente en pull:
    if (Array.isArray(data.movimientos) && !data.ledgers) {
      await this._integrarMovimientosCrudosGmail(data.movimientos);
    }

    if (data.tcVenta && Number(data.tcVenta) > 300) {
      this.config.tipoCambio = {
        ...(this.config.tipoCambio || {}),
        venta: Number(data.tcVenta)
      };
      this._persistirConfigLocal();
    }

    this._guardarMeta({
      ultimaSync: new Date().toLocaleString("es-CR", { timeZone: "America/Costa_Rica" }),
      estado: "conectado",
      ultimoError: ""
    });
    return data;
  }

  /**
   * Botón "Actualizar": dispara la lectura de Gmail en Apps Script (tarea diaria),
   * recibe movimientos nuevos y sincroniza ledgers. Funciona tanto con el Apps Script
   * actualizado como con tu script original mientras lo actualizás.
   */
  async sincronizarConGmail(dias = 14) {
    await this.actualizarTipoCambioPublico().catch(() => {});
    if (!this.tieneConexionRemota()) {
      throw new Error("Configurá primero la URL /exec y tu clave secreta en el ícono de nube.");
    }

    const sep = this.creds.url.includes("?") ? "&" : "?";
    const url = `${this.creds.url}${sep}key=${encodeURIComponent(this.creds.key)}&action=sync&dias=${dias}`;
    const resp = await fetch(url, { method: "GET", redirect: "follow" });
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || "Respuesta de error en Apps Script");

    let nuevosLocales = 0;

    if (data.ledgers && typeof data.ledgers === "object") {
      Object.entries(data.ledgers).forEach(([ym, items]) => {
        if (Array.isArray(items)) {
          this.ledgers[ym] = items;
          this._persistirLedgerLocal(ym);
        }
      });
      await this._conciliarTodosLosLedgersYGuardar();
      nuevosLocales = Number(data.nuevos) || 0;
    } else if (Array.isArray(data.movimientos)) {
      // Compatibilidad inmediata con el script anterior si aún no pegaste el nuevo Code.gs
      nuevosLocales = await this._integrarMovimientosCrudosGmail(data.movimientos);
    }

    if (data.tcVenta && Number(data.tcVenta) > 300) {
      this.config.tipoCambio = {
        ...(this.config.tipoCambio || {}),
        venta: Number(data.tcVenta)
      };
      this._persistirConfigLocal();
    }

    this._guardarMeta({
      ultimaSync: new Date().toLocaleString("es-CR", { timeZone: "America/Costa_Rica" }),
      estado: "conectado",
      ultimoError: ""
    });

    return { nuevos: nuevosLocales, totalLeidos: (data.movimientos || []).length };
  }

  async _integrarMovimientosCrudosGmail(movimientosCrudos) {
    let nuevos = 0;
    const mesesTocados = new Set();
    const ignorarHasta = this.config?.tareaDiaria?.ignorarCorreosHasta || "2026-12-02";

    for (const raw of movimientosCrudos) {
      if (raw.fecha && raw.fecha <= ignorarHasta) continue;
      const ym = ymDeFecha(raw.fecha);
      if (!/^\d{4}-\d{2}$/.test(ym)) continue;
      const lista = this.getLedger(ym);
      if (lista.some((x) => x.id === raw.id)) continue;

      const esMM = Boolean(raw.esMultiMoney);
      const cat = esMM ? "Ahorro MultiMoney" : this.categorizarSegunReglas(raw.comercio);
      let ult4 = raw.ultimos4 || "";
      if (!ult4 && raw.banco === "BAC") ult4 = "9842";

      const umbral = raw.moneda === "USD" ? 250 : 150000;
      const requiereRevision =
        !esMM && (Boolean(raw.sinDescripcion) || !ult4 || !cat || Number(raw.monto) >= umbral);

      lista.push({
        id: raw.id,
        fecha: raw.fecha,
        hora: raw.hora || "12:00",
        ultimos4: ult4,
        banco: raw.banco || "",
        medio: raw.medio || "tc",
        comercio: raw.comercio,
        monto: Number(raw.monto) || 0,
        moneda: raw.moneda || "CRC",
        categoria: cat || "Me",
        tipo: esMM
          ? "traslado_multimoney"
          : (raw.medio === "cuenta" ? "debito_cuenta" : "compra_tc"),
        direccionMM: esMM ? "hacia_mm" : "",
        esSinpe: Boolean(raw.esSinpe),
        reversado: false,
        requiereRevision,
        motivoRevision: raw.sinDescripcion
          ? "SINPE sin descripción: elegí categoría, fijo o MultiMoney"
          : !ult4
            ? "Elegí si fue tarjeta 6461 o 5481"
            : Number(raw.monto) >= umbral
              ? "Monto grande: confirmá categoría"
              : !cat
                ? "Comercio nuevo: confirmá categoría"
                : "",
        origen: "gmail"
      });
      mesesTocados.add(ym);
      nuevos++;
    }

    for (const ym of mesesTocados) {
      this.ledgers[ym] = this._conciliarListaFijosYSinpe(this.ledgers[ym]);
      this.ledgers[ym].sort((a, b) =>
        `${b.fecha} ${b.hora || "00:00"}`.localeCompare(`${a.fecha} ${a.hora || "00:00"}`)
      );
      await this.guardarLedger(ym, this.ledgers[ym]);
    }
    return nuevos;
  }

  async _postAppsScript(bodyObj) {
    const payload = { ...bodyObj, key: this.creds.key };
    const resp = await fetch(this.creds.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    const data = await resp.json();
    if (!data.ok) {
      this._guardarMeta({ estado: "error", ultimoError: data.error || "Error POST" });
      throw new Error(data.error || "Error guardando en Drive");
    }
    this._guardarMeta({
      ultimaSync: new Date().toLocaleString("es-CR", { timeZone: "America/Costa_Rica" }),
      estado: "conectado",
      ultimoError: ""
    });
    return data;
  }
}

function extraerPatronLimpio(comercio) {
  const limpio = normalizarPatron(comercio)
    .replace(/\b(CR|COSTA RICA|SAN JOSE|HEREDIA|ALAJUELA|CARTAGO|ESCAZU|SANTA ANA|LINDORA)\b/g, "")
    .replace(/[*#0-9_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return limpio.length >= 3 ? limpio : normalizarPatron(comercio);
}
