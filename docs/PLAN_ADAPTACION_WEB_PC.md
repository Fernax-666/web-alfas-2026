# Plan de Implementación — Adaptación Exclusiva del Sitio Web en PC (Sin Tocar el APK)

> **Estado:** Guardado para ejecución en la próxima sesión (sin cambios aplicados en código aún).  
> **Base Git:** `1ef5fda` (APK final endurecido y verificado con 98/98 pruebas QA).

---

## Garantía Zero-Touch para Android APK

- **NO modificar** configuraciones ni lógica nativa del APK:
  - `capacitor.config.json`
  - `android-res/AndroidManifest.xml`
  - `build-apk.ps1`
  - `.github/workflows/build-android-apk.yml`
  - `js/services/platformApk.js`
  - Ninguna regla CSS dentro de `@media (max-width: 768px)`
- Todos los cambios visuales y de comportamiento se encapsulan **exclusivamente para PC Web** (`@media (min-width: 769px)` y `ctx.mode === 'desktop' && !ctx.isNativeAPK`).

---

## 1. Navegación en Barra Lateral Izquierda (5 Solapas en PC)

**Archivo:** `css/styles.css` *(dentro de un bloque nuevo `@media (min-width: 769px)`)*

- Reutilizar el `<nav class="mobile-bottom-nav">` existente en:
  - `index.html` (`L294–L315`)
  - `Precarton_Adcionales.html` (`L557–L578`)
  - `Configuraciones.html` (`L549–L570`)
  que ya contiene exactamente las **5 solapas con sus íconos**:
  1. **Agenda**
  2. **Gráficos**
  3. **Historial**
  4. **Precartón**
  5. **Config.**
- Transformación visual en `@media (min-width: 769px)`:
  - Fijar la barra en el **lateral izquierdo** (`position: fixed; top: 0; left: 0; bottom: 0; width: 205px; flex-direction: column;`), con botones horizontales (`ícono + etiqueta`) alineados a la izquierda, estado `.active` destacado y soporte para Tema Claro / Tema Oscuro.
  - Desplazar el área principal con `padding-left: calc(205px + 20px)` en `body` y expandir `.container` (`max-width: 100%`) para aprovechar todo el ancho panorámico de la pantalla en PC.
  - Ocultar en `.desktop-top-nav` los enlaces duplicados (`<a>`) de navegación superior, conservando en `index.html` el botón **`🔄 Sincronizar Sheets`**.

---

## 2. Divisiones por Solapas en PC (Igual que en el APK)

**Archivos:** `css/styles.css` y `js/scripts.js`

- En `@media (min-width: 769px)`, mostrar únicamente la sección activa de `body[data-mobile-tab="agenda|resumen|historial"]`, ocultando las otras dos (`[data-mobile-section="..."]`):
  - **Agenda**: cabecera compacta + 3 KPIs + Calendario a pantalla completa (alto adaptado al viewport de PC).
  - **Gráficos**: los 4 gráficos (Grupos Horarios, Mensual, Anual circular y Barras Horizontales) + tabla Resumen por Policía en grilla ancha de PC.
  - **Historial**: barra de filtros rápidos + tabla de servicios a todo el ancho disponible.
  - **Precartón** y **Config.**: abren sus páginas dedicadas manteniendo visible la misma barra lateral izquierda fija con su solapa activa resaltada.
- En `js/scripts.js` (`actualizarTodo()` y `DOMContentLoaded`):
  - Renderizar solo la solapa activa inicialmente; al cambiar a `Gráficos` cargar `chart.umd.min.js` bajo demanda; al cambiar a `Historial` actualizar tabla/filtros; al volver a `Agenda` llamar a `calendar.updateSize()` para ajustar al ancho con barra lateral en PC.

---

## 3. Omitir Carátula de Inicio en Sitio Web PC (Manteniendo Bienvenida Obligatoria/Opcional)

**Archivo:** `js/scripts.js`

- Crear helper puro **`shouldSkipSplashOnWebPC(platformCtxOverride)`**:
  - Retorna `true` únicamente cuando `!ctx.isNativeAPK && ctx.mode === 'desktop'`.
  - En el **APK** (`isNativeAPK: true`) o móvil (`<= 768px`) retorna `false`, dejando intacta la carátula de inicio del APK.
- En **`inicializarPortadaUnicaAlInicio()`**:
  - Si `shouldSkipSplashOnWebPC()` es `true`: omite `#splashScreenOverlay` (entra directo al sitio web) y ejecuta inmediatamente **`mostrarCartelPrimerInicioSiCorresponde()`**, mostrando el cuadro de bienvenida `#modalBienvenidaPrimerInicio` (1. **Crear Usuario Titular — Obligatorio**, 2. **Vincular Correo Gmail — Opcional**) cuando aún no hay usuario titular configurado.

---

## 4. Caché Web, Pruebas QA y Verificación

- Actualizar versión de caché web (`v53` → `v54`) en `sw.js`, `index.html`, `Configuraciones.html` y `Precarton_Adcionales.html` *(sin modificar empaquetado ni manifiesto nativo del APK)*.
- Agregar bloque de pruebas **#22** en `tests/services.test.js` verificando:
  1. `shouldSkipSplashOnWebPC({ isNativeAPK: false, mode: 'desktop' }) === true` (omite carátula en PC Web).
  2. `shouldSkipSplashOnWebPC({ isNativeAPK: true, mode: 'apk' }) === false` (mantiene intacta la carátula en APK).
  3. Reglas de barra lateral izquierda y división de solapas encapsuladas exclusivamente en `@media (min-width: 769px)`.
  4. Cero estilos inline (`style=`) en los 3 HTML y 100% de las pruebas previas aprobadas.
- Ejecutar verificación completa:
  - `node tests/services.test.js` → 100% PASS (`0 FALLARON`).
  - `audit_console_errors.js` y `audit_runtime_dom.js` → `[]` y `[]`.
