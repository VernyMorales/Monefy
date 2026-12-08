/**
 * MONEFY — Utilidades de formato numérico y calendario bancario de Costa Rica
 * Regla de formato estricta:
 * - Colones: ₡1.234 (puntos para miles, sin decimales en vista general; opcional exacto)
 * - Dólares: US$ 12,34 (coma decimal y punto de miles)
 */

const FERIADOS_FIJOS_CR = new Set([
  "01-01", // Año Nuevo
  "04-11", // Juan Santamaría
  "05-01", // Día del Trabajador
  "07-25", // Anexión de Nicoya
  "08-02", // Virgen de los Ángeles
  "08-15", // Día de la Madre
  "09-15", // Independencia
  "12-25"  // Navidad
]);

export function esModoPrivado() {
  try {
    return localStorage.getItem("monefy_privacy") === "1";
  } catch {
    return false;
  }
}

export function fmtCRC(valor, conDecimales = false) {
  if (esModoPrivado()) return "₡ •••••";
  const num = Number(valor) || 0;
  const signo = num < 0 ? "-" : "";
  const abs = Math.abs(num);

  if (conDecimales) {
    const fijo = abs.toFixed(2);
    const [ent, dec] = fijo.split(".");
    const miles = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${signo}₡${miles},${dec}`;
  }

  const redondeado = Math.round(abs);
  const miles = String(redondeado).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${signo}₡${miles}`;
}

export function fmtUSD(valor) {
  if (esModoPrivado()) return "US$ ••,••";
  const num = Number(valor) || 0;
  const signo = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  const fijo = abs.toFixed(2);
  const [ent, dec] = fijo.split(".");
  const miles = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${signo}US$ ${miles},${dec}`;
}

export function fmtMonto(valor, moneda = "CRC", conDecimalesCRC = false) {
  return moneda === "USD" ? fmtUSD(valor) : fmtCRC(valor, conDecimalesCRC);
}

/**
 * Obtiene la fecha actual en zona horaria America/Costa_Rica como "YYYY-MM-DD"
 */
export function hoyISO() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = {};
  partes.forEach((p) => { map[p.type] = p.value; });
  return `${map.year}-${map.month}-${map.day}`;
}

export function parseISO(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function toISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ymDeFecha(iso) {
  return String(iso || "").slice(0, 7);
}

export function diasEnMes(anio, mes1a12) {
  return new Date(anio, mes1a12, 0).getDate();
}

export function esFinDeSemanaOFeriadoCR(date) {
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return true;
  const mmdd = `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return FERIADOS_FIJOS_CR.has(mmdd);
}

/**
 * Para tarjetas de crédito: si cae en fin de semana o feriado, pasa al SIGUIENTE día hábil.
 */
export function siguienteDiaHabil(dateInput) {
  const d = typeof dateInput === "string" ? parseISO(dateInput) : new Date(dateInput.getTime());
  while (esFinDeSemanaOFeriadoCR(d)) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}

/**
 * Para salario (15 y último de mes): si cae en fin de semana o feriado, cae el ÚLTIMO día hábil ANTES.
 */
export function anteriorDiaHabil(dateInput) {
  const d = typeof dateInput === "string" ? parseISO(dateInput) : new Date(dateInput.getTime());
  while (esFinDeSemanaOFeriadoCR(d)) {
    d.setDate(d.getDate() - 1);
  }
  return d;
}

export function diferenciaDias(isoDesde, isoHasta) {
  const a = parseISO(isoDesde);
  const b = parseISO(isoHasta);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function sumarDias(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function sumarMesesYM(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1, 12, 0, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];
const DIAS_CORTOS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

export function fmtFechaCorta(iso) {
  if (!iso) return "—";
  const d = parseISO(iso);
  return `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`;
}

export function fmtMesAnio(ym) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return `${MESES_LARGOS[(m || 1) - 1]} ${y}`;
}

export function normalizarPatron(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}

export function lunesDeEstaSemana(hoyStr) {
  const d = parseISO(hoyStr);
  const dow = d.getDay(); // 0 dom, 1 lun...
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toISO(d);
}
