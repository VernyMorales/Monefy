# Monefy — Salud Financiera (PWA para Android + Google Apps Script)

## Estructura de la base de datos (separada del HTML)
- `Monefy_config_main.json` (`config/main`): tarjetas, cuenta BAC (`CRC` y `USD`), colchón, ingresos, gastos fijos, metas, cuotas Tasa 0 y reglas de comercios.
- `Monefy_ledger_AAAA-MM.json` (`ledger/AAAA-MM`): movimientos mensuales leídos desde Gmail o ingresados manualmente.
- Semilla inicial local: `data/seed.json`.

## 1. Actualizar tu Google Apps Script (manteniendo tu misma URL `/exec`)
1. Abrí tu proyecto actual en `script.google.com`.
2. Reemplazá el código por el contenido de `backend/Code.gs`.
3. Escribí tu contraseña en `const CLAVE_SECRETA = "..."` (línea 13).
4. Arriba a la derecha: **Implementar > Gestionar implementaciones > Editar (lápiz) > Versión: Nueva versión > Implementar**.
5. Para dejar activa la tarea diaria de medianoche (**00:00 CR**): seleccioná la función `instalarTareaMedianoche` arriba y dale a **Ejecutar** una sola vez.

## 2. Publicar e instalar en tu Android
Como Monefy no tiene claves ni datos quemados en el código (todo vive en tu Google Drive protegido por `CLAVE_SECRETA`), podés alojar esta carpeta gratis en segundos en:
- **GitHub Pages** (subiendo este repositorio y activando Pages en la rama `main`), o
- **Cloudflare Pages / Netlify Drop** (arrastrando la carpeta `monefy`).

Luego en tu **Android**:
1. Abrí el enlace en **Google Chrome**.
2. Tocá el botón **☁️** arriba a la derecha y pegá tu URL `/exec` y tu `CLAVE_SECRETA` una sola vez.
3. Tocá el menú `⋮` de Chrome > **Instalar aplicación** (o *Agregar a la pantalla principal*).
