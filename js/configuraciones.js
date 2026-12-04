/**
 * @file configuraciones.js
 * @description Controlador modular de la página dedicada `Configuraciones.html`.
 * Gestiona:
 *  1. Temas Visuales (Tema Claro Original y Tema Oscuro) + Selector de Portada de Inicio (Portada 1 y Portada 2).
 *  2. Actualización de Montos (Tarifas en grilla de 2 por línea) con recálculo automático.
 *  3. Base de Datos Local, Vinculación con Correo Gmail (creación de archivo Google Sheets en la cuenta activa)
 *     y activación de Notificaciones (lectura 3 veces al día + 2 alertas 1 día antes del servicio).
 *  4. Gestión de Policías y Empresas.
 */

(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = factory();
    } else {
        root.AlfaConfiguraciones = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const Utils = (typeof window !== 'undefined' && window.AlfaUtils) ? window.AlfaUtils : (typeof require === 'function' ? require('./utils/helpers.js') : {});
    const Calculator = (typeof window !== 'undefined' && window.AlfaCalculator) ? window.AlfaCalculator : (typeof require === 'function' ? require('./services/calculator.js') : {});
    const Database = (typeof window !== 'undefined' && window.AlfaDatabase) ? window.AlfaDatabase : (typeof require === 'function' ? require('./services/database.js') : {});
    const Storage = (typeof window !== 'undefined' && window.AlfaStorage) ? window.AlfaStorage : (typeof require === 'function' ? require('./services/storage.js') : {});
    const CloudSync = (typeof window !== 'undefined' && window.AlfaCloudSync) ? window.AlfaCloudSync : (typeof require === 'function' ? require('./services/cloudSync.js') : {});
    const PlatformPC = (typeof window !== 'undefined' && window.AlfaPlatformPC) ? window.AlfaPlatformPC : (typeof require === 'function' ? require('./services/platformPc.js') : {});
    const PlatformAPK = (typeof window !== 'undefined' && window.AlfaPlatformAPK) ? window.AlfaPlatformAPK : (typeof require === 'function' ? require('./services/platformApk.js') : {});
    const Notifications = (typeof window !== 'undefined' && window.AlfaNotifications) ? window.AlfaNotifications : (typeof require === 'function' ? require('./services/notifications.js') : {});

    const escapeHTML = Utils.escapeHTML;
    const sanitizeColor = Utils.sanitizeColor;
    const CATEGORIAS = Storage.CATEGORIAS;
    const FIRST_RUN_ONBOARDING_KEY = 'alfa_first_run_onboarding_done';
    const LOCAL_TITULAR_KEY = 'alfa_usuario_titular_local';

    const initialState = Storage.initStorage(Utils);
    let config = initialState.config;
    let policias = initialState.policias;
    let empresas = initialState.empresas;
    let coloresPolicia = initialState.coloresPolicia;
    let _editandoPolicia = null;

    function safeParse(key, fallback) {
        return Utils.safeParse(typeof localStorage !== 'undefined' ? localStorage : {}, key, fallback);
    }

    function mostrarNotificacion(msg, color = "var(--primary)") {
        const notifElem = document.getElementById("notificacion");
        if (!notifElem) return;
        notifElem.style.background = sanitizeColor(color, "var(--primary)");
        notifElem.textContent = msg;
        notifElem.classList.add("show");
        setTimeout(() => notifElem.classList.remove("show"), 3500);
    }

    // =========================================================================
    // 1. GESTIÓN DE TEMAS VISUALES Y PORTADAS DE INICIO
    // =========================================================================

    function seleccionarTemaApp(themeName) {
        const applied = Utils.applyTheme(themeName);
        actualizarBotonesTemaUI(applied);
        const nombresTema = {
            light: "Tema Claro Original",
            dark: "Tema Oscuro"
        };
        mostrarNotificacion(`Tema aplicado: ${nombresTema[applied] || applied}`, "var(--primary)");
    }

    function actualizarBotonesTemaUI(activeTheme) {
        const btns = document.querySelectorAll(".theme-option-btn");
        btns.forEach(btn => {
            const isMatch = btn.getAttribute("data-theme-val") === activeTheme;
            btn.classList.toggle("active", isMatch);
        });
    }

    function seleccionarPortadaApp(coverId) {
        const chosen = Utils.setSplashCover(coverId);
        if (Utils.applySplashCoverIconTheme) {
            Utils.applySplashCoverIconTheme(chosen.id);
        }
        actualizarTarjetasPortadaUI(chosen.id);
        mostrarNotificacion(`Portada e íconos aplicados: ${chosen.nombre}`, "var(--secondary)");
    }

    function actualizarTarjetasPortadaUI(activeCoverId) {
        const cards = document.querySelectorAll(".splash-option-card");
        cards.forEach(card => {
            const isMatch = card.getAttribute("data-splash-id") === activeCoverId;
            card.classList.toggle("active", isMatch);
        });

        const coverObj = Utils.getCoverIconSet ? Utils.getCoverIconSet(activeCoverId) : (Utils.AVAILABLE_SPLASH_COVERS[activeCoverId] || Utils.AVAILABLE_SPLASH_COVERS.portada_1);
        const stripTitle = document.getElementById("lblTemaIconosActivos");
        if (stripTitle && coverObj) {
            stripTitle.textContent = `Tema de Íconos Activo: ${coverObj.nombre}`;
        }
    }

    function previsualizarPortadaActiva() {
        const activeId = Utils.getSavedSplashCover();
        const coverObj = Utils.AVAILABLE_SPLASH_COVERS[activeId] || Utils.AVAILABLE_SPLASH_COVERS.portada_1;
        const overlay = document.getElementById("splashPreviewOverlay");
        const img = document.getElementById("splashPreviewImg");
        if (img) img.src = coverObj.src;
        if (overlay) overlay.classList.remove("display-none");
    }

    function cerrarPreviewPortada() {
        const overlay = document.getElementById("splashPreviewOverlay");
        if (overlay) overlay.classList.add("display-none");
    }

    /**
     * Contrae todas las secciones numeradas (1 a 5) de Configuraciones para que al abrir la solapa
     * todas se encuentren contraídas por defecto.
     */
    function contraerTodasLasSeccionesConfig() {
        const cards = document.querySelectorAll(".accordion-card[data-acc-section]");
        cards.forEach(card => {
            card.classList.remove("active");
            const btn = card.querySelector(".accordion-trigger-btn");
            const chev = card.querySelector(".accordion-chevron");
            if (btn) btn.setAttribute("aria-expanded", "false");
            if (chev) chev.textContent = "▶";
        });
    }

    /**
     * Abre la sección numerada seleccionada (1 a 5) y contrae automáticamente las demás secciones.
     * @param {number|string} sectionNumber - Número de la sección a expandir.
     */
    function toggleSeccionConfig(sectionNumber) {
        const targetStr = String(sectionNumber);
        const cards = document.querySelectorAll(".accordion-card[data-acc-section]");
        cards.forEach(card => {
            const sec = card.getAttribute("data-acc-section");
            const btn = card.querySelector(".accordion-trigger-btn");
            const chev = card.querySelector(".accordion-chevron");
            if (sec === targetStr) {
                const isAlreadyActive = card.classList.contains("active");
                card.classList.toggle("active", !isAlreadyActive);
                if (btn) btn.setAttribute("aria-expanded", !isAlreadyActive ? "true" : "false");
                if (chev) chev.textContent = !isAlreadyActive ? "▼" : "▶";
            } else {
                card.classList.remove("active");
                if (btn) btn.setAttribute("aria-expanded", "false");
                if (chev) chev.textContent = "▶";
            }
        });
    }

    // =========================================================================
    // 2. ACTUALIZACIÓN DE MONTOS (TARIFAS) Y RECÁLCULO DE EVENTOS
    // =========================================================================

    function initInputsTarifas() {
        const container = document.getElementById("panelCostos");
        if (!container) return;
        container.innerHTML = "";
        CATEGORIAS.forEach(categoriaKey => {
            const safeKey = escapeHTML(categoriaKey);
            const safeVal = Number(config[categoriaKey]) || 0;
            const group = document.createElement("div");
            group.className = "form-group margin-0";
            group.innerHTML = `
                <label for="costo_${safeKey}">Cat. ${safeKey}</label>
                <input type="number" id="costo_${safeKey}" value="${safeVal}" step="0.01" inputmode="decimal">
            `;
            container.appendChild(group);
        });
    }

    function guardarConfiguracionTarifas(referenceYM) {
        CATEGORIAS.forEach(categoriaKey => {
            const inputElem = document.getElementById(`costo_${categoriaKey}`);
            if (inputElem) {
                const val = parseFloat(inputElem.value);
                config[categoriaKey] = (Number.isFinite(val) && val >= 0) ? val : 0;
            }
        });
        Storage.saveConfig(config);
        const recalcStats = recalcularEventosGuardados(referenceYM);
        mostrarNotificacion(
            `Montos actualizados para el mes en curso (${recalcStats.currentYM}) y meses siguientes (${recalcStats.updatedCount} turnos actualizados, ${recalcStats.preservedPastCount} históricos protegidos)`,
            "var(--secondary)"
        );
        CloudSync.sincronizarTarifasCloud(config).then(() => actualizarEstadoBaseDatosUI());
        return recalcStats;
    }

    /**
     * Recalcula los montos de los servicios guardados APLICANDO ÚNICAMENTE al mes en curso (`currentYM`)
     * y a meses futuros ya cargados (ej. mes siguiente), para que se actualicen los cálculos en las solapas
     * de Gráficos y KPIs SIN SOBRESCRIBIR NUNCA los montos históricos de meses anteriores (`evYM < currentYM`).
     * @param {string|Date} [referenceYM] - Mes de referencia opcional `"YYYY-MM"` o `Date` (por defecto el mes actual del sistema).
     * @param {Array} [eventsOverride] - Lista opcional de eventos (útil para entornos Node.js/pruebas sin `localStorage`).
     * @returns {{currentYM: string, updatedCount: number, preservedPastCount: number, updatedMonths: string[], events: Array}}
     */
    function recalcularEventosGuardados(referenceYM, eventsOverride, configOverride) {
        const currentYM = (typeof referenceYM === 'string' && /^\d{4}-\d{2}$/.test(referenceYM))
            ? referenceYM
            : Utils.getLocalYM(referenceYM instanceof Date ? referenceYM : new Date());
        const activeConfig = (configOverride && typeof configOverride === 'object') ? configOverride : config;

        const evs = Array.isArray(eventsOverride) ? eventsOverride : safeParse("eventos", []);
        if (!Array.isArray(evs) || evs.length === 0) {
            return { currentYM, updatedCount: 0, preservedPastCount: 0, updatedMonths: [], events: [] };
        }

        let updatedCount = 0;
        let preservedPastCount = 0;
        const updatedMonthsSet = new Set();

        evs.forEach(ev => {
            const props = ev.extendedProps || ev;
            const fechaStr = String(ev.start || props.fecha || "").split("T")[0];
            const evYM = fechaStr.slice(0, 7);

            // REGLA ESTRICTA: Prohibido sobrescribir montos de meses anteriores al mes en curso
            if (!/^\d{4}-\d{2}$/.test(evYM) || evYM < currentYM) {
                preservedPastCount++;
                return;
            }

            // Solo actualizar mes en curso (evYM === currentYM) y meses siguientes cargados (evYM > currentYM)
            if (props.turno && props.empresa && fechaStr && empresas[props.empresa]) {
                const nuevoCosto = Calculator.calcularCostoTurno(props.turno, fechaStr, empresas[props.empresa], activeConfig);
                if (!props.cat || props.cat === nuevoCosto.cat) {
                    props.cost = nuevoCosto.cost;
                    props.vh = nuevoCosto.vh;
                    props.detail = nuevoCosto.detail;
                } else if (activeConfig[props.cat] !== undefined) {
                    const vh = Number(activeConfig[props.cat]) || 0;
                    props.vh = vh;
                    props.cost = vh * (Number(props.h) || 8);
                }
                if (ev.extendedProps) {
                    ev.extendedProps = props;
                }
                updatedCount++;
                updatedMonthsSet.add(evYM);
            } else if (props.cat && activeConfig[props.cat] !== undefined) {
                const vh = Number(activeConfig[props.cat]) || 0;
                props.vh = vh;
                props.cost = vh * (Number(props.h) || 8);
                if (ev.extendedProps) {
                    ev.extendedProps = props;
                }
                updatedCount++;
                updatedMonthsSet.add(evYM);
            }
        });

        Storage.saveEventos(evs);
        return {
            currentYM,
            updatedCount,
            preservedPastCount,
            updatedMonths: Array.from(updatedMonthsSet).sort(),
            events: evs
        };
    }

    // =========================================================================
    // 3. VINCULACIÓN CON CORREO GMAIL Y NOTIFICACIONES AUTOMÁTICAS
    // =========================================================================

    function cargarEstadoCuentaGmailUI() {
        const acc = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
        const inputEmail = document.getElementById("inputGmailCuenta");
        const selTitular = document.getElementById("selPoliciaTitular");
        const boxCrearTitular = document.getElementById("boxCrearPoliciaTitularGmail");
        const banner = document.getElementById("gmailCuentaActivaBanner");
        const verifyBox = document.getElementById("gmailSheetVerifyBox");
        const lblEstructura = document.getElementById("lblEstadoEstructuraSheet");
        const lblEmail = document.getElementById("lblGmailVinculado");
        const lblSheet = document.getElementById("lblSheetVinculada");
        const lblPolTitular = document.getElementById("lblPoliciaTitularVinculado");
        const btnDesvincular = document.getElementById("btnDesvincularGmail");

        if (selTitular) {
            selTitular.innerHTML = `
                <option value="__CREAR_NUEVO__">➕ Crear Nuevo Policía Predefinido...</option>
            `;
            policias.forEach(p => {
                const op = document.createElement("option");
                op.value = p.nombre;
                op.textContent = p.jerarquia ? `${p.jerarquia} ${p.nombre}` : p.nombre;
                selTitular.appendChild(op);
            });
        }

        if (acc && acc.email) {
            const sheetTitle = acc.sheetName || `Web_Alfas_2026_${acc.email.split('@')[0]}`;
            if (inputEmail) inputEmail.value = acc.email;
            if (selTitular) {
                if (acc.policiaTitular && policias.some(p => p.nombre === acc.policiaTitular)) {
                    selTitular.value = acc.policiaTitular;
                    if (boxCrearTitular) boxCrearTitular.style.display = "none";
                } else {
                    selTitular.value = "__CREAR_NUEVO__";
                    if (boxCrearTitular) boxCrearTitular.style.display = "block";
                }
            }
            if (lblEmail) lblEmail.textContent = acc.email;
            if (lblSheet) lblSheet.textContent = sheetTitle;
            if (lblPolTitular) {
                const foundPol = policias.find(p => p.nombre === acc.policiaTitular);
                lblPolTitular.textContent = foundPol
                    ? (foundPol.jerarquia ? `${foundPol.jerarquia} ${foundPol.nombre}` : foundPol.nombre)
                    : (acc.policiaTitular || "Sin asignar");
            }
            const lblPermisos = document.getElementById("lblPermisosEscrituraBorradoSheet");
            if (lblPermisos) {
                if (acc.autoCreateSupportedOnServer) {
                    lblPermisos.textContent = `🟢 Planilla personal "${sheetTitle}" creada automáticamente en Google Drive`;
                } else {
                    lblPermisos.textContent = `⚠️ Base Local activa — Planilla "${sheetTitle}" pendiente de verificación en Google Drive`;
                }
            }
            const inputDirectUrl = document.getElementById("inputDirectGoogleSheetUrl");
            const isSafeUrl = Utils.isValidGoogleSheetsUrl
                ? (acc.sheetUrl && Utils.isValidGoogleSheetsUrl(acc.sheetUrl))
                : (acc.sheetUrl && acc.sheetUrl.includes("docs.google.com/spreadsheets"));
            if (inputDirectUrl && isSafeUrl) {
                inputDirectUrl.value = acc.sheetUrl;
            }
            if (banner) banner.style.display = "block";
            if (btnDesvincular) btnDesvincular.classList.remove("display-none");
            if (verifyBox) {
                verifyBox.style.display = "block";
                const tabsStr = (acc.tabsCreated && acc.tabsCreated.length > 0)
                    ? acc.tabsCreated.join(", ")
                    : "servicios, POLICIA, EMPRESAS, TARIFAS";
                if (lblEstructura) {
                    lblEstructura.textContent = acc.autoCreateSupportedOnServer
                        ? `🟢 Archivo "${sheetTitle}" creado y verificado en Google Drive con sus solapas (${tabsStr}).`
                        : `⚠️ Perfil "${sheetTitle}" guardado en Base Local (sin conexión verificada con Google Sheets aún).`;
                }
            }
        } else {
            const localTitular = (typeof localStorage !== 'undefined') ? String(localStorage.getItem(LOCAL_TITULAR_KEY) || "").trim() : "";
            if (selTitular && localTitular && policias.some(p => p.nombre === localTitular)) {
                selTitular.value = localTitular;
                if (boxCrearTitular) boxCrearTitular.style.display = "none";
            } else {
                if (selTitular) selTitular.value = "__CREAR_NUEVO__";
                if (boxCrearTitular) boxCrearTitular.style.display = "block";
            }
            if (banner) banner.style.display = "none";
            if (verifyBox) verifyBox.style.display = "none";
            if (btnDesvincular) btnDesvincular.classList.add("display-none");
        }
    }

    /**
     * Guarda únicamente el Usuario Titular (obligatorio en el primer uso) en la Base de Datos Local
     * sin requerir vincular todavía un correo de Gmail.
     */
    function guardarSoloUsuarioTitularLocal() {
        const selTitular = document.getElementById("selPoliciaTitular");
        const inputNuevoPol = document.getElementById("inputNuevoPoliciaTitularGmail");
        const selJerTitular = document.getElementById("selJerarquiaTitularGmail");

        const titularRes = ensureTitularPoliceOnGmailLink({
            selectedPolicia: selTitular ? selTitular.value : "",
            nuevoNombre: inputNuevoPol ? inputNuevoPol.value.trim() : "",
            nuevaJerarquia: selJerTitular ? selJerTitular.value : "Sgto. Ayte."
        });

        if (!titularRes.ok || !titularRes.policiaTitular) {
            if (inputNuevoPol) inputNuevoPol.focus();
            mostrarNotificacion(titularRes.message || "Ingrese el apellido y nombre del Usuario Titular", "var(--warning)");
            return { ok: false };
        }

        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(LOCAL_TITULAR_KEY, titularRes.policiaTitular);
                localStorage.setItem(FIRST_RUN_ONBOARDING_KEY, 'true');
            } catch (_) {}
        }

        if (inputNuevoPol) inputNuevoPol.value = "";
        inicializarListasEntidades();
        cargarEstadoCuentaGmailUI();
        actualizarEstadoBaseDatosUI();
        mostrarNotificacion(
            `✅ Usuario Titular guardado: ${titularRes.policiaTitular}. Ya puede usar Alfas o vincular su correo Gmail cuando lo desee.`,
            "var(--secondary)"
        );
        return titularRes;
    }

    function onCambioSelectorPoliciaTitular(val) {
        const boxCrearTitular = document.getElementById("boxCrearPoliciaTitularGmail");
        if (!boxCrearTitular) return;
        if (val === "__CREAR_NUEVO__" || !val) {
            boxCrearTitular.style.display = "block";
            const inputNuevo = document.getElementById("inputNuevoPoliciaTitularGmail");
            if (inputNuevo) inputNuevo.focus();
        } else {
            boxCrearTitular.style.display = "none";
        }
    }

    /**
     * Registra o recupera el Policía Titular al vincular un correo Gmail para que quede predefinido
     * en el calendario y en las alertas personalizadas (24h antes).
     * @param {{selectedPolicia?: string, nuevoNombre?: string, nuevaJerarquia?: string}} params
     * @returns {{ok: boolean, policiaTitular: string, created: boolean, message?: string}}
     */
    function ensureTitularPoliceOnGmailLink({ selectedPolicia = "", nuevoNombre = "", nuevaJerarquia = "Sgto. Ayte." } = {}) {
        const cleanNuevo = String(nuevoNombre || "").trim();
        const cleanSel = String(selectedPolicia || "").trim();

        // 1. Si el usuario ingresó un nuevo nombre de policía titular (o eligió __CREAR_NUEVO__)
        if (cleanNuevo || cleanSel === "__CREAR_NUEVO__") {
            if (!cleanNuevo) {
                return {
                    ok: false,
                    policiaTitular: "",
                    created: false,
                    message: "Para vincular el correo debe crear o seleccionar el Policía Predefinido para el calendario y las alertas"
                };
            }
            const existingIdx = policias.findIndex(p => p.nombre.toLowerCase() === cleanNuevo.toLowerCase());
            let finalName = cleanNuevo;
            let created = false;
            if (existingIdx === -1) {
                coloresPolicia[cleanNuevo] = Utils.ensureDistinctEventColor
                    ? Utils.ensureDistinctEventColor(Utils.colorAleatorio(), cleanNuevo)
                    : '#0d9488';
                policias.unshift({ nombre: cleanNuevo, jerarquia: String(nuevaJerarquia || "").trim() });
                Storage.saveColores(coloresPolicia);
                Storage.savePolicias(policias, coloresPolicia);
                created = true;
            } else {
                finalName = policias[existingIdx].nombre;
                if (nuevaJerarquia && !policias[existingIdx].jerarquia) {
                    policias[existingIdx].jerarquia = nuevaJerarquia;
                    Storage.savePolicias(policias, coloresPolicia);
                }
            }
            return { ok: true, policiaTitular: finalName, created };
        }

        // 2. Si seleccionó un policía existente del padrón
        if (cleanSel) {
            return { ok: true, policiaTitular: cleanSel, created: false };
        }

        return {
            ok: false,
            policiaTitular: "",
            created: false,
            message: "Cree o seleccione un Policía Predefinido para mostrar en el calendario y recibir alertas personalizadas"
        };
    }

    async function verificarYCrearEstructuraSheetGmail() {
        const inputEmail = document.getElementById("inputGmailCuenta");
        const selTitular = document.getElementById("selPoliciaTitular");
        const email = inputEmail ? inputEmail.value.trim() : "";
        const policiaTitular = selTitular ? selTitular.value : "";

        if (!Utils.isValidGmailAddress(email)) {
            return mostrarNotificacion("Ingrese un correo de Gmail válido para chequear y crear la estructura del archivo", "var(--danger)");
        }

        mostrarNotificacion(`Verificando servidor Google Sheets activo y sincronizando estructura de 4 solapas para ${email}...`, "var(--primary)");
        const evs = safeParse("eventos", []);
        const res = await CloudSync.verificarYCrearEstructuraSheetCloud({
            email,
            policiaTitular,
            snapshot: { config, policias, empresas, eventos: evs }
        });

        if (res.ok) {
            cargarEstadoCuentaGmailUI();
            actualizarEstadoBaseDatosUI();
            await ejecutarRastreoYDiagnosticoRealSheet();
            mostrarNotificacion(res.message, "var(--secondary)");
        } else {
            mostrarNotificacion(res.message || "No se pudo verificar la estructura", "var(--danger)");
        }
    }

    /**
     * Rastrea en vivo dónde se están guardando los datos (Base Local vs Google Sheets en la nube),
     * verifica cuántos registros reales hay en la nube y muestra el informe detallado en pantalla.
     */
    async function ejecutarRastreoYDiagnosticoRealSheet() {
        const inputEmail = document.getElementById("inputGmailCuenta");
        const email = inputEmail && inputEmail.value.trim() ? inputEmail.value.trim() : "";
        const panel = document.getElementById("panelRastreoRealGoogleSheets");
        const cuerpo = document.getElementById("cuerpoRastreoRealGoogleSheets");

        mostrarNotificacion("🔎 Rastreando ubicación real del archivo en Base Local y en Google Drive / Sheets...", "var(--primary)");

        const evs = safeParse("eventos", []);
        const diag = await CloudSync.rastrearYVerificarUbicacionRealArchivoCloud({
            email,
            snapshot: { config, policias, empresas, eventos: evs }
        });

        // Actualizar cuenta vinculada con el estado verificado en vivo antes de refrescar los banners superiores
        const accActual = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
        if (accActual && accActual.email) {
            CloudSync.saveLinkedGmailAccount({
                ...accActual,
                sheetId: diag.detectedSheetId || accActual.sheetId || "",
                sheetUrl: diag.detectedSheetUrl || accActual.sheetUrl || "",
                cloudCreated: Boolean(diag.newFileCreatedInDrive),
                autoCreateSupportedOnServer: Boolean(diag.newFileCreatedInDrive),
                remoteTurnosCount: diag.remoteTurnosCount,
                realCloudFileName: diag.realCloudSheetName
            });
        }

        if (panel && cuerpo) {
            const ubicacionDriveTxt = diag.newFileCreatedInDrive
                ? `(ubicado en tu Google Drive)`
                : `(almacenamiento local independiente)`;

            cuerpo.innerHTML = `
                <ol class="gmail-trace-list">
                    <li>
                        ${diag.newFileCreatedInDrive
                            ? `<strong class="gmail-trace-status-ok">✅ Creado y verificado en tu Google Drive.</strong>`
                            : `<strong class="gmail-trace-status-warn">ℹ️ Perfil activo en Base Local.</strong>`
                        }
                        <ul class="gmail-trace-sublist">
                            <li><code>${escapeHTML(diag.realCloudSheetName)}</code> ${ubicacionDriveTxt}.</li>
                            <li><b>Conexión al Servidor Google Sheets:</b> ${diag.remoteSheetReachable ? '<span class="gmail-trace-status-ok">🟢 CONECTADO Y ACTIVO</span>' : '<span class="gmail-trace-status-err">🔴 Sin conexión</span>'}</li>
                            <li><b>Registros en Solapa <code>servicios</code> (Nube):</b></li>
                            <li><b>${escapeHTML(diag.remoteTurnosCount)} turnos guardados en Google Sheets</b> (en Base Local: <b>${escapeHTML(diag.localTurnosCount)} turnos</b>).</li>
                        </ul>
                    </li>
                    <li>
                        <b>Estado de Estructura de las 5 Solapas en Google Sheets:</b>
                        <ul class="gmail-trace-sublist">
                            <li><code>servicios</code>: ${escapeHTML(diag.tabsStatus.servicios)}</li>
                            <li><code>POLICIA</code>: ${escapeHTML(diag.tabsStatus.POLICIA)} - (${policias.length} efectivos)</li>
                            <li><code>EMPRESAS</code>: ${escapeHTML(diag.tabsStatus.EMPRESAS)} - (${Object.keys(empresas).length} empresas)</li>
                            <li><code>TARIFAS</code>: ${escapeHTML(diag.tabsStatus.TARIFAS)} - (${Object.keys(config).length} categorías)</li>
                            <li><code>PRECARTON</code>: ${escapeHTML(diag.tabsStatus.PRECARTON || 'Base Local')}</li>
                        </ul>
                    </li>
                </ol>
            `;
            panel.classList.remove("display-none");
        }

        cargarEstadoCuentaGmailUI();
        mostrarNotificacion(`Rastreo completado: ${diag.remoteTurnosCount} turnos hallados en Google Sheets ("${diag.realCloudSheetName}")`, "var(--secondary)");
        return diag;
    }

    /**
     * Copia al portapapeles el código actualizado de GoogleAppsScript_AutoSheet.gs para que el usuario
     * pueda actualizar su WebApp si desea que Google Apps Script cree archivos nuevos automáticamente.
     */
    async function copiarCodigoAppsScriptAutoCreacion() {
        try {
            const res = await fetch("bdd/GoogleAppsScript_AutoSheet.gs");
            const codeText = res.ok ? await res.text() : "";
            if (codeText && typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(codeText);
                mostrarNotificacion("📋 Código de GoogleAppsScript_AutoSheet.gs copiado. Péguelo en script.google.com e implemente nueva versión.", "var(--secondary)");
                return true;
            }
            const txtDirect = document.getElementById("textareaRespaldoJsonDirecto");
            const boxDirect = document.getElementById("boxRespaldoJsonDirecto");
            if (txtDirect && boxDirect && codeText) {
                txtDirect.value = codeText;
                boxDirect.classList.remove("display-none");
                mostrarNotificacion("📋 Código mostrado en el cuadro inferior para copiarlo a script.google.com", "var(--primary)");
                return true;
            }
        } catch (_) {}
        mostrarNotificacion("Consulte el archivo bdd/GoogleAppsScript_AutoSheet.gs del proyecto", "var(--warning)");
        return false;
    }

    /**
     * Guarda un link directo de Google Sheets (`https://docs.google.com/spreadsheets/d/...`) pegado por el usuario.
     */
    function guardarUrlDirectaGoogleSheet() {
        const inputDirectUrl = document.getElementById("inputDirectGoogleSheetUrl");
        const rawUrl = inputDirectUrl ? inputDirectUrl.value.trim() : "";
        const validUrl = Utils.isValidGoogleSheetsUrl
            ? Utils.isValidGoogleSheetsUrl(rawUrl)
            : /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]{10,}/.test(rawUrl);
        if (!validUrl) {
            return mostrarNotificacion("Pegue un link válido HTTPS de Google Sheets (https://docs.google.com/spreadsheets/d/...)", "var(--warning)");
        }
        const acc = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
        const inputEmail = document.getElementById("inputGmailCuenta");
        const email = (acc && acc.email) ? acc.email : (inputEmail ? inputEmail.value.trim() : "usuario@gmail.com");
        CloudSync.saveLinkedGmailAccount({
            ...(acc || {}),
            email,
            sheetUrl: rawUrl
        });
        cargarEstadoCuentaGmailUI();
        mostrarNotificacion("✅ Link directo de Google Sheets guardado. Ahora el botón Abrir irá directo a su planilla.", "var(--secondary)");
    }

    /**
     * Construye la matriz de las 4 solapas oficiales (`servicios`, `POLICIA`, `EMPRESAS`, `TARIFAS`)
     * incluso si alguna lista está vacía (incluye siempre la fila de cabeceras) y genera/comparte
     * el archivo `.xlsx` (`Web_Alfas_2026_<usuario>.xlsx`) compatible al 100% con Google Sheets y Google Drive.
     */
    function buildFourTabsWorkbookMatrices() {
        const sanitize = Utils.sanitizeForSpreadsheet || (v => v);
        const evs = safeParse("eventos", []);

        const serviciosRows = [['Fecha', 'Empresa', 'Policia', 'Turno', 'Categoria', 'Hora', 'Costo']];
        (Array.isArray(evs) ? evs : []).forEach(ev => {
            const p = ev.extendedProps || ev;
            const fecha = String(ev.start || p.fecha || '').split('T')[0];
            if (!fecha) return;
            serviciosRows.push([
                sanitize(fecha),
                sanitize(p.empresa || ''),
                sanitize(p.policia || ''),
                sanitize(p.turno || ''),
                sanitize(p.cat || p.categoria || 'A'),
                Number(p.h || p.hora || 8),
                Number(p.cost || p.costo || 0)
            ]);
        });

        const policiaRows = [['Nombre Completo', 'Jerarquía']];
        (Array.isArray(policias) ? policias : []).forEach(pol => {
            const nombre = typeof pol === 'object' ? (pol.nombre || '') : String(pol);
            const jer = typeof pol === 'object' ? (pol.jerarquia || '') : '';
            if (nombre) policiaRows.push([sanitize(nombre), sanitize(jer)]);
        });

        const empresasRows = [['Nombre', 'Turnos', 'Cat.Sem', 'Cat.Fin', 'N°Serv', 'Tel', 'Dom', 'Barrio', 'Referente', 'Tel.Ref', 'Pol.Enc', 'Tel.PolEnc']];
        Object.entries(empresas || {}).forEach(([empName, emp]) => {
            const e = emp || {};
            empresasRows.push([
                sanitize(empName),
                sanitize(Array.isArray(e.turnos) ? e.turnos.join(', ') : String(e.turnos || '')),
                sanitize(e.catSemana || 'A'),
                sanitize(e.catFinde || 'AP'),
                sanitize(e.nroServicio || ''),
                sanitize(e.telefono || ''),
                sanitize(e.domicilio || ''),
                sanitize(e.barrio || ''),
                sanitize(e.referente || ''),
                sanitize(e.telReferente || ''),
                sanitize(e.policiaEnc || ''),
                sanitize(e.telPoliciaEnc || '')
            ]);
        });

        const tarifasRows = [['Categoría', 'Valor Hora']];
        Object.entries(config || {}).forEach(([catKey, val]) => {
            tarifasRows.push([sanitize(catKey), Number(val) || 0]);
        });

        return {
            servicios: serviciosRows,
            POLICIA: policiaRows,
            EMPRESAS: empresasRows,
            TARIFAS: tarifasRows
        };
    }

    async function exportarYGuardarArchivoGoogleSheets4Solapas() {
        try {
            const acc = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
            const inputEmail = document.getElementById("inputGmailCuenta");
            const email = (acc && acc.email) ? acc.email : (inputEmail ? inputEmail.value.trim() : "");
            const baseTitle = (acc && acc.sheetName)
                ? acc.sheetName
                : (email && email.includes('@') ? `Web_Alfas_2026_${email.split('@')[0]}` : 'Web_Alfas_2026_GoogleSheets');
            const fileName = `${baseTitle.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;

            const matrices = buildFourTabsWorkbookMatrices();

            if (typeof XLSX === 'undefined') {
                mostrarNotificacion("La librería SheetJS no está cargada en este entorno", "var(--warning)");
                return { saved: false, fileName, matrices };
            }

            const wb = XLSX.utils.book_new();
            Object.entries(matrices).forEach(([tabName, aoa]) => {
                const ws = XLSX.utils.aoa_to_sheet(aoa);
                XLSX.utils.book_append_sheet(wb, ws, tabName);
            });

            const ctx = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isNativeAPK: false, isMobileViewport: false };
            if (ctx.isNativeAPK || ctx.isMobileViewport) {
                const base64Xlsx = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
                const fileRes = await PlatformAPK.writeNativeFileAndroid(fileName, base64Xlsx);
                const { Share } = PlatformAPK.getCapacitorPlugins ? PlatformAPK.getCapacitorPlugins() : {};
                if (fileRes.saved && Share && typeof Share.share === 'function' && fileRes.uri) {
                    try {
                        await Share.share({
                            title: fileName,
                            text: `📊 Planilla Completa (${fileName}) con las 4 solapas: servicios, POLICIA, EMPRESAS, TARIFAS — Lista para guardar en Google Drive / Google Sheets`,
                            url: fileRes.uri,
                            files: [fileRes.uri],
                            dialogTitle: 'Guardar Planilla de 4 Solapas en Google Drive / Google Sheets'
                        });
                    } catch (_) {}
                } else {
                    XLSX.writeFile(wb, fileName);
                }
                mostrarNotificacion(`📊 Archivo "${fileName}" (4 solapas) creado y listo para subir a Google Drive`, "var(--secondary)");
                return { saved: true, fileName, matrices };
            }

            XLSX.writeFile(wb, fileName);
            mostrarNotificacion(`📊 Archivo "${fileName}" (4 solapas: servicios, POLICIA, EMPRESAS, TARIFAS) descargado`, "var(--secondary)");
            return { saved: true, fileName, matrices };
        } catch (err) {
            console.error("Error generando archivo de 4 solapas para Google Sheets:", err);
            mostrarNotificacion("No se pudo generar el archivo de 4 solapas", "var(--danger)");
            return { saved: false };
        }
    }

    /**
     * Abre Google Drive o la planilla creada en Google Sheets para verificar visualmente el archivo en la nube.
     * Si `forzarApertura` es `false`, solo se abre automáticamente por única vez tras crear/verificar.
     * @param {boolean} [forzarApertura=true]
     */
    function abrirArchivoEnGoogleDrive(forzarApertura = true) {
        if (!CloudSync || typeof CloudSync.abrirArchivoSheetEnGoogleDrive !== 'function') return;
        const acc = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
        if (!acc || !acc.email) {
            if (forzarApertura) {
                mostrarNotificacion("Primero vincule su correo de Gmail para abrir el archivo en Google Drive", "var(--warning)");
            }
            return;
        }
        const openRes = CloudSync.abrirArchivoSheetEnGoogleDrive({ forceOpen: Boolean(forzarApertura) });
        if (openRes && openRes.opened) {
            mostrarNotificacion(`📂 Abriendo Google Drive para visualizar "${acc.sheetName}"...`, "var(--primary)");
        }
    }

    /**
     * Controla el modal visual de proceso paso a paso mientras se vincula Gmail,
     * se verifica Google Sheets y se rastrea la ubicación del archivo, impidiendo
     * que el usuario toque otra acción hasta ver el cuadro final de activado.
     * @param {{open?: boolean, step?: number, title?: string, detail?: string, percent?: number, done?: boolean}} state
     */
    function actualizarProcesoVinculacionUI({ open = true, step = 1, title = "", detail = "", percent = 15, done = false } = {}) {
        const modal = document.getElementById("modalProcesoVinculacionGmail");
        const spinner = document.getElementById("spinnerProcesoVinculacionGmail");
        const titleEl = document.getElementById("tituloProcesoVinculacionGmail");
        const detailEl = document.getElementById("detalleProcesoVinculacionGmail");
        const fillEl = document.getElementById("barraProcesoVinculacionFill");
        const hintEl = document.getElementById("hintProcesoVinculacionGmail");
        const btnUnif = document.getElementById("btnUnificadoGmailCloud");

        if (!open) {
            if (modal) modal.style.display = "none";
            if (btnUnif) {
                btnUnif.disabled = false;
                btnUnif.textContent = "🔗 Vincular Gmail, Rastrear y Verificar + Chequear Servidor";
            }
            return;
        }

        if (modal) modal.style.display = "flex";
        if (btnUnif) {
            btnUnif.disabled = true;
            btnUnif.textContent = done ? "✅ Vinculación Activada" : "⏳ Procesando vinculación...";
        }
        if (titleEl && title) titleEl.textContent = title;
        if (detailEl && detail) detailEl.textContent = detail;
        if (fillEl) fillEl.style.width = `${Math.max(10, Math.min(100, Number(percent) || 15))}%`;

        if (spinner) {
            if (done) {
                spinner.classList.add("done");
                spinner.textContent = "✓";
            } else {
                spinner.classList.remove("done");
                spinner.textContent = "";
            }
        }
        if (hintEl) {
            hintEl.textContent = done
                ? "✅ Proceso finalizado. Mostrando tu cuadro de cuenta activada..."
                : "Por favor aguarde sin tocar otra opción hasta ver el cuadro de activado...";
        }

        const stepLabels = [
            "1. Vinculando cuenta Gmail y Policía Predefinido",
            "2. Creando / verificando planilla en Google Drive",
            "3. Chequeando servidor activo y estructura de solapas",
            "4. Rastreando archivo en la nube y activando alertas"
        ];
        stepLabels.forEach((lbl, idx) => {
            const stepNum = idx + 1;
            const li = document.getElementById(`stepLink${stepNum}`);
            if (!li) return;
            li.classList.remove("active", "done");
            if (done || stepNum < step) {
                li.classList.add("done");
                li.textContent = `✅ ${lbl}`;
            } else if (stepNum === step) {
                li.classList.add("active");
                li.textContent = `⏳ ${lbl}...`;
            } else {
                li.textContent = `○ ${lbl}`;
            }
        });
    }

    /**
     * Acción unificada en un solo botón:
     * 1. Vincula la cuenta de Gmail y registra/fija el Policía Predefinido.
     * 2. Chequea el servidor activo de Google Apps Script y verifica/crea la estructura de solapas.
     * 3. Rastrea y verifica en vivo la ubicación del archivo en Google Drive y en Base Local.
     * Muestra en todo momento el progreso paso a paso hasta desplegar el cuadro de activado.
     */
    async function vincularRastrearYChequearServidorUnificado() {
        const inputEmail = document.getElementById("inputGmailCuenta");
        const selTitular = document.getElementById("selPoliciaTitular");
        const inputNuevoPol = document.getElementById("inputNuevoPoliciaTitularGmail");
        const selJerTitular = document.getElementById("selJerarquiaTitularGmail");

        const email = inputEmail ? inputEmail.value.trim() : "";
        const selectedPolicia = selTitular ? selTitular.value : "";
        const nuevoNombre = inputNuevoPol ? inputNuevoPol.value.trim() : "";
        const nuevaJerarquia = selJerTitular ? selJerTitular.value : "Sgto. Ayte.";

        if (!Utils.isValidGmailAddress(email)) {
            return mostrarNotificacion("Ingrese un correo electrónico válido (ej: usuario@gmail.com)", "var(--danger)");
        }

        const titularRes = ensureTitularPoliceOnGmailLink({
            selectedPolicia,
            nuevoNombre,
            nuevaJerarquia
        });
        if (!titularRes.ok || !titularRes.policiaTitular) {
            const inputNuevo = document.getElementById("inputNuevoPoliciaTitularGmail");
            if (inputNuevo) inputNuevo.focus();
            return mostrarNotificacion(titularRes.message, "var(--warning)");
        }

        const policiaTitular = titularRes.policiaTitular;
        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(LOCAL_TITULAR_KEY, policiaTitular);
                localStorage.setItem(FIRST_RUN_ONBOARDING_KEY, 'true');
            } catch (_) {}
        }
        if (titularRes.created) {
            if (inputNuevoPol) inputNuevoPol.value = "";
            inicializarListasEntidades();
        }

        const inputDirectUrl = document.getElementById("inputDirectGoogleSheetUrl");
        const rawDirectVal = inputDirectUrl ? inputDirectUrl.value.trim() : "";
        const directSheetUrl = (rawDirectVal && (!Utils.isValidGoogleSheetsUrl || Utils.isValidGoogleSheetsUrl(rawDirectVal)))
            ? rawDirectVal
            : "";

        const evs = safeParse("eventos", []);
        const snapshot = { config, policias, empresas, eventos: evs };

        try {
            // Paso 1: Inicio de vinculación
            actualizarProcesoVinculacionUI({
                open: true,
                step: 1,
                percent: 20,
                title: "Vinculando cuenta Gmail...",
                detail: `Configurando perfil ${email} (${policiaTitular})...`
            });

            // Paso 2: Creación/vinculación de planilla en Google Drive
            actualizarProcesoVinculacionUI({
                open: true,
                step: 2,
                percent: 45,
                title: "Conectando con Google Drive...",
                detail: `Creando / verificando planilla en la nube para ${email}...`
            });
            const res = await CloudSync.vincularGmailYCrearSheet({
                email,
                policiaTitular,
                snapshot
            });

            if (directSheetUrl) {
                CloudSync.saveLinkedGmailAccount({
                    ...(res.account || {}),
                    email,
                    policiaTitular,
                    sheetUrl: directSheetUrl
                });
            }

            // Paso 3: Chequeo de servidor activo y estructura de solapas
            actualizarProcesoVinculacionUI({
                open: true,
                step: 3,
                percent: 72,
                title: "Verificando servidor Google Sheets...",
                detail: "Validando estructura de solapas (servicios, POLICIA, EMPRESAS, TARIFAS, PRECARTON)..."
            });
            if (CloudSync && typeof CloudSync.verificarYCrearEstructuraSheetCloud === 'function') {
                await CloudSync.verificarYCrearEstructuraSheetCloud({
                    email,
                    policiaTitular,
                    snapshot
                });
            }

            // Paso 4: Rastreo en vivo y programación de alertas
            actualizarProcesoVinculacionUI({
                open: true,
                step: 4,
                percent: 90,
                title: "Finalizando activación...",
                detail: "Rastreando archivo en Google Drive y programando alertas..."
            });
            const diag = await ejecutarRastreoYDiagnosticoRealSheet();

            cargarEstadoCuentaGmailUI();
            actualizarEstadoBaseDatosUI();

            if (Notifications && typeof Notifications.scheduleServiceReminders === 'function') {
                await Notifications.scheduleServiceReminders(evs, { policiaTitular });
            }

            // Completado 100%: mostrar confirmación visual real (nube creada vs solo local sin conexión)
            const cloudVerified = Boolean(diag && diag.newFileCreatedInDrive && diag.remoteSheetReachable);
            actualizarProcesoVinculacionUI({
                open: true,
                step: 4,
                percent: 100,
                done: cloudVerified,
                title: cloudVerified ? "¡Cuenta Vinculada y Activada!" : "⚠️ Guardado en Base Local",
                detail: cloudVerified
                    ? `${email} • Planilla creada en Google Drive (${diag.remoteTurnosCount} turnos sincronizados)`
                    : `No se pudo crear/verificar la planilla en Google Drive (${(diag && diag.connectionError) || 'Sin conexión'}).`
            });

            await new Promise(resolve => setTimeout(resolve, 950));
            actualizarProcesoVinculacionUI({ open: false });

            const bannerActivado = document.getElementById("gmailCuentaActivaBanner");
            if (bannerActivado && typeof bannerActivado.scrollIntoView === 'function') {
                bannerActivado.scrollIntoView({ behavior: "smooth", block: "center" });
            }

            if (cloudVerified) {
                mostrarNotificacion(
                    `✅ Vinculado, Planilla Creada en Google Drive y Servidor Activo (${diag.remoteTurnosCount} turnos sincronizados)`,
                    "var(--secondary)"
                );
            } else {
                mostrarNotificacion(
                    `⚠️ Perfil guardado en Base Local, pero falló la conexión con Google Sheets (${(diag && diag.connectionError) || 'Sin conexión'}). Reintente con internet.`,
                    "var(--warning)"
                );
            }
            return { ok: cloudVerified, linkResult: res, diag };
        } catch (err) {
            actualizarProcesoVinculacionUI({ open: false });
            mostrarNotificacion("No se pudo completar la vinculación con Google Sheets. Verifique su conexión e intente nuevamente.", "var(--danger)");
            return { ok: false, error: err && err.message ? err.message : String(err) };
        }
    }

    async function vincularCuentaGmailYCrearSheet() {
        return vincularRastrearYChequearServidorUnificado();
    }

    async function autenticarYOtorgarPermisosGoogleSheets() {
        const inputEmail = document.getElementById("inputGmailCuenta");
        const selTitular = document.getElementById("selPoliciaTitular");
        const inputNuevoPol = document.getElementById("inputNuevoPoliciaTitularGmail");
        const selJerTitular = document.getElementById("selJerarquiaTitularGmail");

        const email = inputEmail ? inputEmail.value.trim() : "";
        if (!Utils.isValidGmailAddress(email)) {
            return mostrarNotificacion("Ingrese su correo de Gmail primero para autenticar y verificar la conexión con Google Sheets", "var(--danger)");
        }

        const titularRes = ensureTitularPoliceOnGmailLink({
            selectedPolicia: selTitular ? selTitular.value : "",
            nuevoNombre: inputNuevoPol ? inputNuevoPol.value.trim() : "",
            nuevaJerarquia: selJerTitular ? selJerTitular.value : "Sgto. Ayte."
        });
        const policiaTitular = titularRes.ok ? titularRes.policiaTitular : "";
        const evs = safeParse("eventos", []);

        mostrarNotificacion(`🔐 Verificando permisos de Lectura y Escritura en Google Sheets para ${email}...`, "var(--primary)");

        const authRes = await CloudSync.autenticarYOtorgarPermisosGoogleCloud({
            email,
            policiaTitular,
            snapshot: { config, policias, empresas, eventos: evs },
            openInteractivePopup: false
        });

        if (authRes.ok) {
            cargarEstadoCuentaGmailUI();
            actualizarEstadoBaseDatosUI();
            mostrarNotificacion(authRes.message, "var(--secondary)");
        } else {
            mostrarNotificacion(authRes.message || "No se pudo completar la verificación", "var(--danger)");
        }
    }

    function desvincularCuentaGmail() {
        if (!confirm("¿Desea desvincular la cuenta de Gmail activa en este dispositivo?")) return;
        CloudSync.unlinkGmailAccount();
        const inputEmail = document.getElementById("inputGmailCuenta");
        if (inputEmail) inputEmail.value = "";
        cargarEstadoCuentaGmailUI();
        mostrarNotificacion("Cuenta de Gmail desvinculada", "var(--warning)");
    }

    async function activarYProbarNotificaciones() {
        if (!Notifications) return;
        const perm = await Notifications.requestNotificationPermissions();
        const evs = safeParse("eventos", []);
        const acc = CloudSync.getLinkedGmailAccount ? CloudSync.getLinkedGmailAccount() : null;
        const localTitular = (typeof localStorage !== 'undefined') ? String(localStorage.getItem(LOCAL_TITULAR_KEY) || "").trim() : "";
        const policiaTitular = (acc && acc.policiaTitular) ? acc.policiaTitular : localTitular;

        const res = await Notifications.scheduleServiceReminders(evs, { policiaTitular });
        await Notifications.dispatchImmediateNotification({
            title: "🔔 Alertas Web Alfas 2026 Activadas",
            body: `Monitoreo activo (3 lecturas/día y 2 alertas 24h antes). Turnos programados mañana (${res.tomorrowYMD}): ${res.tomorrowCount}.`
        });

        actualizarEstadoBaseDatosUI();
        mostrarNotificacion(
            perm.granted
                ? `Notificaciones activas (${res.scheduledCount} alertas programadas, ${res.tomorrowCount} turnos mañana)`
                : "Alertas internas activadas (habilite permisos de notificación en su dispositivo)",
            perm.granted ? "var(--secondary)" : "var(--warning)"
        );
    }

    // =========================================================================
    // 4. GESTIÓN DE POLICÍAS Y EMPRESAS
    // =========================================================================

    function etiquetaPolicia(policiaObj) {
        if (!policiaObj) return "";
        return policiaObj.jerarquia ? `[${policiaObj.jerarquia}] ${policiaObj.nombre}` : policiaObj.nombre;
    }

    function nombresPolicias() {
        return policias.map(p => p.nombre);
    }

    function inicializarListasEntidades() {
        const lPol = document.getElementById("listaPolicias");
        const lEmp = document.getElementById("listaEmpresas");
        const countPol = document.getElementById("countPolicias");

        if (lPol) {
            lPol.innerHTML = "";
            policias.forEach(p => {
                const op = document.createElement("option");
                op.value = p.nombre;
                op.textContent = etiquetaPolicia(p);
                lPol.appendChild(op);
            });
        }
        if (countPol) countPol.textContent = String(policias.length);

        if (lEmp) {
            lEmp.innerHTML = "";
            Object.keys(empresas).forEach(empName => {
                const op = document.createElement("option");
                op.value = empName;
                op.textContent = empName;
                lEmp.appendChild(op);
            });
            verTurnosEmpresa();
        }
    }

    function agregarPolicia() {
        const n = document.getElementById("nuevoPolicia").value.trim();
        const j = document.getElementById("jerarquiaPolicia").value;
        if (!n) return mostrarNotificacion("Ingrese el nombre del efectivo", "var(--danger)");

        if (_editandoPolicia) {
            const idx = policias.findIndex(p => p.nombre === _editandoPolicia);
            if (idx !== -1) {
                if (_editandoPolicia !== n) {
                    coloresPolicia[n] = coloresPolicia[_editandoPolicia] || Utils.colorAleatorio();
                    delete coloresPolicia[_editandoPolicia];
                }
                policias[idx] = { nombre: n, jerarquia: j };
            }
            _editandoPolicia = null;
            document.getElementById("editandoBannerPol").style.display = "none";
            document.getElementById("btnAgregarPolicia").textContent = "+ Agregar Policía";
            mostrarNotificacion("Policía actualizado con éxito", "var(--secondary)");
        } else {
            if (nombresPolicias().includes(n)) return mostrarNotificacion("El policía ya se encuentra registrado", "var(--warning)");
            coloresPolicia[n] = Utils.colorAleatorio();
            policias.push({ nombre: n, jerarquia: j });
            mostrarNotificacion("Policía registrado", "var(--secondary)");
        }

        Storage.saveColores(coloresPolicia);
        Storage.savePolicias(policias, coloresPolicia);
        document.getElementById("nuevoPolicia").value = "";
        document.getElementById("jerarquiaPolicia").value = "";
        inicializarListasEntidades();
        cargarEstadoCuentaGmailUI();
        CloudSync.sincronizarPoliciasCloud(policias).then(() => actualizarEstadoBaseDatosUI());
    }

    function modificarPolicia() {
        const nombre = document.getElementById("listaPolicias").value;
        if (!nombre) return mostrarNotificacion("Seleccione un policía de la lista", "var(--warning)");
        const pol = policias.find(p => p.nombre === nombre);
        if (!pol) return;
        document.getElementById("nuevoPolicia").value = pol.nombre;
        document.getElementById("jerarquiaPolicia").value = pol.jerarquia || "";
        _editandoPolicia = pol.nombre;
        document.getElementById("editandoNombrePol").textContent = pol.nombre;
        document.getElementById("editandoBannerPol").style.display = "block";
        document.getElementById("btnAgregarPolicia").textContent = "✔ Actualizar Policía";
        mostrarNotificacion("Modifique los datos y presione Actualizar", "var(--primary)");
    }

    function eliminarPolicia() {
        const n = document.getElementById("listaPolicias").value;
        if (!n) return mostrarNotificacion("Seleccione un policía a eliminar", "var(--warning)");
        if (!confirm(`¿Confirma eliminar al efectivo "${n}"?`)) return;
        policias = policias.filter(p => p.nombre !== n);
        Storage.savePolicias(policias, coloresPolicia);
        inicializarListasEntidades();
        cargarEstadoCuentaGmailUI();
        mostrarNotificacion("Policía eliminado", "var(--danger)");
        CloudSync.sincronizarPoliciasCloud(policias).then(() => actualizarEstadoBaseDatosUI());
    }

    function agregarEmpresa() {
        const n = document.getElementById("nuevoEmpresa").value.trim().toUpperCase();
        const t = document.getElementById("rangoTurnos").value.split(",").map(x => x.trim()).filter(Boolean);
        const catS = document.getElementById("catSemana").value;
        const catF = document.getElementById("catFinde").value;
        if (!n || t.length === 0) return mostrarNotificacion("Complete nombre de empresa y turnos", "var(--danger)");

        const nroServicio = document.getElementById("empNroServicio").value.trim();
        const domicilio = document.getElementById("empDomicilio").value.trim();
        const barrio = document.getElementById("empBarrio").value.trim();
        const telefono = document.getElementById("empTelefono").value.trim();
        const referente = document.getElementById("empReferente").value.trim();
        const telReferente = document.getElementById("empTelReferente").value.trim();
        const policiaEnc = document.getElementById("empPoliciaEncargado").value.trim();
        const telPoliciaEnc = document.getElementById("empTelPoliciaEncargado").value.trim();
        const esActualizacion = Boolean(empresas[n]);

        empresas[n] = {
            turnos: t, catSemana: catS, catFinde: catF,
            nroServicio, domicilio, barrio, telefono,
            referente, telReferente, policiaEnc, telPoliciaEnc
        };
        Storage.saveEmpresas(empresas);

        ["nuevoEmpresa", "rangoTurnos", "empNroServicio", "empDomicilio", "empBarrio",
            "empTelefono", "empReferente", "empTelReferente", "empPoliciaEncargado", "empTelPoliciaEncargado"
        ].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = "";
        });

        const editBanner = document.getElementById("editandoBanner");
        if (editBanner) editBanner.style.display = "none";
        const btnEmp = document.getElementById("btnAgregarEmpresa");
        if (btnEmp) btnEmp.textContent = "+ Guardar Empresa";

        inicializarListasEntidades();
        mostrarNotificacion(esActualizacion ? "Empresa actualizada" : "Empresa registrada", "var(--secondary)");
        CloudSync.sincronizarEmpresasCloud(empresas).then(() => actualizarEstadoBaseDatosUI());
    }

    function verTurnosEmpresa() {
        const empresaKey = document.getElementById("listaEmpresas") ? document.getElementById("listaEmpresas").value : "";
        const infoContainer = document.getElementById("infoTurnos");
        if (!infoContainer) return;
        if (!empresaKey || !empresas[empresaKey]) {
            infoContainer.textContent = "";
            return;
        }
        const emp = empresas[empresaKey];
        const turnosTexto = (emp.turnos || []).map(t => escapeHTML(t)).join(", ");
        let html = `<b>Turnos:</b> ${turnosTexto} &nbsp;|&nbsp; <b>Cat. Sem:</b> ${escapeHTML(emp.catSemana)} &nbsp;|&nbsp; <b>Cat. Fin:</b> ${escapeHTML(emp.catFinde)}`;
        if (emp.nroServicio) html += `<br><b>N° Servicio:</b> ${escapeHTML(emp.nroServicio)}`;
        if (emp.domicilio) html += ` &nbsp;|&nbsp; <b>Domicilio:</b> ${escapeHTML(emp.domicilio)}`;
        if (emp.barrio) html += ` &nbsp;|&nbsp; <b>Barrio:</b> ${escapeHTML(emp.barrio)}`;
        if (emp.telefono) html += ` &nbsp;|&nbsp; <b>Teléfono:</b> ${escapeHTML(emp.telefono)}`;
        if (emp.referente) html += `<br><b>Referente:</b> ${escapeHTML(emp.referente)}`;
        if (emp.telReferente) html += ` &nbsp;|&nbsp; <b>Tel. Referente:</b> ${escapeHTML(emp.telReferente)}`;
        if (emp.policiaEnc) html += `<br><b>Policía Encargado:</b> ${escapeHTML(emp.policiaEnc)}`;
        if (emp.telPoliciaEnc) html += ` &nbsp;|&nbsp; <b>Tel. Policía Enc.:</b> ${escapeHTML(emp.telPoliciaEnc)}`;
        infoContainer.innerHTML = html;
    }

    function modificarEmpresa() {
        const nombre = document.getElementById("listaEmpresas").value;
        if (!nombre || !empresas[nombre]) return mostrarNotificacion("Seleccione una empresa", "var(--warning)");
        const emp = empresas[nombre];
        document.getElementById("nuevoEmpresa").value = nombre;
        document.getElementById("rangoTurnos").value = (emp.turnos || []).join(", ");
        document.getElementById("catSemana").value = emp.catSemana || "A";
        document.getElementById("catFinde").value = emp.catFinde || "AP";
        document.getElementById("empNroServicio").value = emp.nroServicio || "";
        document.getElementById("empTelefono").value = emp.telefono || "";
        document.getElementById("empDomicilio").value = emp.domicilio || "";
        document.getElementById("empBarrio").value = emp.barrio || "";
        document.getElementById("empReferente").value = emp.referente || "";
        document.getElementById("empTelReferente").value = emp.telReferente || "";
        document.getElementById("empPoliciaEncargado").value = emp.policiaEnc || "";
        document.getElementById("empTelPoliciaEncargado").value = emp.telPoliciaEnc || "";

        document.getElementById("editandoNombre").textContent = nombre;
        document.getElementById("editandoBanner").style.display = "block";
        const btnEmp = document.getElementById("btnAgregarEmpresa");
        if (btnEmp) btnEmp.textContent = "✔ Actualizar Empresa";
        mostrarNotificacion("Datos cargados en el formulario", "var(--primary)");
    }

    function eliminarEmpresa() {
        const e = document.getElementById("listaEmpresas").value;
        if (!e) return mostrarNotificacion("Seleccione una empresa", "var(--warning)");
        if (!confirm(`¿Confirma eliminar la empresa "${e}"?`)) return;
        delete empresas[e];
        Storage.saveEmpresas(empresas);
        inicializarListasEntidades();
        mostrarNotificacion("Empresa eliminada", "var(--danger)");
        CloudSync.sincronizarEmpresasCloud(empresas).then(() => actualizarEstadoBaseDatosUI());
    }

    /**
     * Construye el objeto completo de respaldo `alfas.json` (incluyendo eventos, tarifas, policías, empresas y precartones).
     * @returns {{payload: Object, jsonString: string, countEventos: number}}
     */
    function buildAlfasBackupPayload() {
        const evs = safeParse("eventos", []);
        const precartonRegistros = Storage.loadPrecartonRegistros ? Storage.loadPrecartonRegistros() : safeParse("precarton_registros", []);
        const planillas = {};
        if (typeof localStorage !== 'undefined' && typeof localStorage.length === 'number') {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith("planilla_")) {
                    planillas[k] = safeParse(k, {});
                }
            }
        }

        const payload = {
            app: "Web Alfas 2026",
            version: 22,
            exportedAt: new Date().toISOString(),
            splashCover: Utils.getSavedSplashCover ? Utils.getSavedSplashCover() : "portada_1",
            theme: Utils.getSavedTheme ? Utils.getSavedTheme() : "light",
            config,
            policias,
            empresas,
            coloresPolicia,
            planillas,
            precarton_registros: Array.isArray(precartonRegistros) ? precartonRegistros : [],
            eventos: Array.isArray(evs) ? evs : []
        };

        return {
            payload,
            jsonString: JSON.stringify(payload, null, 2),
            countEventos: Array.isArray(evs) ? evs.length : 0
        };
    }

    /**
     * Exporta `alfas.json` delegando según plataforma:
     * - En Android APK: usa `PlatformAPK.exportJsonFileAPK` (@capacitor/filesystem + @capacitor/share).
     * - En Windows PC: usa `PlatformPC.exportJsonFilePC` (Blob URL download).
     */
    async function descargarRespaldoJSON() {
        try {
            const { jsonString, countEventos } = buildAlfasBackupPayload();
            const fileName = "alfas.json";
            const ctx = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isNativeAPK: false, isMobileViewport: false };

            // Mostrar también en el cuadro de respaldo directo por si el usuario desea copiarlo o verificarlo
            const txtDirect = document.getElementById("textareaRespaldoJsonDirecto");
            const boxDirect = document.getElementById("boxRespaldoJsonDirecto");
            if (txtDirect) txtDirect.value = jsonString;
            if (boxDirect) boxDirect.classList.remove("display-none");

            if (ctx.isNativeAPK || ctx.isMobileViewport) {
                const resApk = await PlatformAPK.exportJsonFileAPK(jsonString, fileName, true);
                if (resApk && resApk.saved) {
                    mostrarNotificacion(`✅ alfas.json (${countEventos} turnos) guardado en ${resApk.directory}`, "var(--secondary)");
                    return resApk;
                }
            }

            const resPc = await PlatformPC.exportJsonFilePC(jsonString, fileName);
            mostrarNotificacion(`✅ Archivo alfas.json (${countEventos} turnos) descargado en ${resPc.path}`, "var(--secondary)");
            return resPc;
        } catch (err) {
            console.error("Error exportando alfas.json:", err);
            mostrarNotificacion("Error al exportar alfas.json. Use el cuadro de copia directa.", "var(--danger)");
            return { saved: false };
        }
    }

    /**
     * Parsea y restaura un contenido JSON de respaldo (`alfas.json`), aceptando tanto:
     *  1) Un arreglo directo de eventos `[ { start, extendedProps }, ... ]` o `[ { fecha, empresa, policia, turno }, ... ]`
     *  2) Un objeto completo de respaldo `{ eventos: [...], config: {...}, policias: [...], empresas: {...}, planillas: {...} }`
     * @param {string|Object|Array} rawInput 
     * @returns {{ok: boolean, countEventos: number, restoredConfig: boolean, restoredPolicias: boolean, restoredEmpresas: boolean, message: string}}
     */
    function parseAndRestoreAlfasJson(rawInput) {
        try {
            let parsed = rawInput;
            if (typeof rawInput === 'string') {
                const cleanText = rawInput.replace(/^\uFEFF/, '').trim();
                if (!cleanText) {
                    return { ok: false, countEventos: 0, restoredConfig: false, restoredPolicias: false, restoredEmpresas: false, message: "El archivo JSON está vacío" };
                }
                if (cleanText.length > 5 * 1024 * 1024) {
                    return { ok: false, countEventos: 0, restoredConfig: false, restoredPolicias: false, restoredEmpresas: false, message: "El archivo alfas.json excede el tamaño máximo permitido (5 MB)" };
                }
                parsed = Utils.safeJsonParseString
                    ? Utils.safeJsonParseString(cleanText, null)
                    : JSON.parse(cleanText, (pk, pv) => (pk === '__proto__' || pk === 'constructor' || pk === 'prototype') ? undefined : pv);
            }

            if (!parsed || typeof parsed !== 'object') {
                return { ok: false, countEventos: 0, restoredConfig: false, restoredPolicias: false, restoredEmpresas: false, message: "Formato de archivo alfas.json inválido" };
            }

            let rawEventos = [];
            let restoredConfig = false;
            let restoredPolicias = false;
            let restoredEmpresas = false;

            if (Array.isArray(parsed)) {
                rawEventos = parsed;
            } else {
                if (Array.isArray(parsed.eventos)) {
                    rawEventos = parsed.eventos;
                } else if (Array.isArray(parsed.servicios)) {
                    rawEventos = parsed.servicios;
                } else if (Array.isArray(parsed.data)) {
                    rawEventos = parsed.data;
                }

                if (parsed.config && typeof parsed.config === 'object' && !Array.isArray(parsed.config)) {
                    CATEGORIAS.forEach(catKey => {
                        const num = Number(parsed.config[catKey]);
                        if (Number.isFinite(num) && num >= 0 && num <= 10000000) {
                            config[catKey] = num;
                            restoredConfig = true;
                        }
                    });
                    if (restoredConfig) Storage.saveConfig(config);
                }

                if (parsed.coloresPolicia && typeof parsed.coloresPolicia === 'object' && !Array.isArray(parsed.coloresPolicia)) {
                    Object.entries(parsed.coloresPolicia).forEach(([polName, colVal]) => {
                        if (!polName || polName === '__proto__' || polName === 'constructor' || polName === 'prototype') return;
                        coloresPolicia[String(polName).trim().slice(0, 120)] = sanitizeColor(colVal, '#0d9488');
                    });
                    Storage.saveColores(coloresPolicia);
                }

                if (Array.isArray(parsed.policias) && parsed.policias.length > 0) {
                    const cleanPols = parsed.policias
                        .slice(0, 500)
                        .map(p => (typeof p === 'object' && p !== null)
                            ? { nombre: String(p.nombre || '').trim().slice(0, 120), jerarquia: String(p.jerarquia || '').trim().slice(0, 60) }
                            : { nombre: String(p || '').trim().slice(0, 120), jerarquia: '' })
                        .filter(p => Boolean(p.nombre));
                    if (cleanPols.length > 0) {
                        policias = cleanPols;
                        policias.forEach(p => {
                            coloresPolicia[p.nombre] = Utils.ensureDistinctEventColor
                                ? Utils.ensureDistinctEventColor(coloresPolicia[p.nombre], p.nombre)
                                : '#0d9488';
                        });
                        Storage.saveColores(coloresPolicia);
                        Storage.savePolicias(policias, coloresPolicia);
                        restoredPolicias = true;
                    }
                }

                if (parsed.empresas && typeof parsed.empresas === 'object' && !Array.isArray(parsed.empresas) && Object.keys(parsed.empresas).length > 0) {
                    const cleanEmpresas = {};
                    Object.entries(parsed.empresas).slice(0, 100).forEach(([rawName, rawEmp]) => {
                        const empName = String(rawName || '').trim().slice(0, 120);
                        if (!empName || empName === '__proto__' || empName === 'constructor' || empName === 'prototype') return;
                        if (Array.isArray(rawEmp)) {
                            cleanEmpresas[empName] = {
                                turnos: rawEmp.slice(0, 12).map(t => String(t || '').trim().slice(0, 40)).filter(Boolean),
                                catSemana: 'A',
                                catFinde: 'AP'
                            };
                        } else if (rawEmp && typeof rawEmp === 'object') {
                            cleanEmpresas[empName] = {
                                turnos: (Array.isArray(rawEmp.turnos) ? rawEmp.turnos : []).slice(0, 12).map(t => String(t || '').trim().slice(0, 40)).filter(Boolean),
                                catSemana: String(rawEmp.catSemana || 'A').trim().slice(0, 10),
                                catFinde: String(rawEmp.catFinde || 'AP').trim().slice(0, 10),
                                nroServicio: String(rawEmp.nroServicio || '').trim().slice(0, 40),
                                domicilio: String(rawEmp.domicilio || '').trim().slice(0, 160),
                                barrio: String(rawEmp.barrio || '').trim().slice(0, 100),
                                telefono: String(rawEmp.telefono || '').trim().slice(0, 40),
                                referente: String(rawEmp.referente || '').trim().slice(0, 120),
                                telReferente: String(rawEmp.telReferente || '').trim().slice(0, 40),
                                policiaEnc: String(rawEmp.policiaEnc || '').trim().slice(0, 120),
                                telPoliciaEnc: String(rawEmp.telPoliciaEnc || '').trim().slice(0, 40)
                            };
                        }
                    });
                    if (Object.keys(cleanEmpresas).length > 0) {
                        empresas = cleanEmpresas;
                        Storage.saveEmpresas(empresas);
                        restoredEmpresas = true;
                    }
                }

                if (parsed.planillas && typeof parsed.planillas === 'object' && !Array.isArray(parsed.planillas) && typeof localStorage !== 'undefined') {
                    Object.entries(parsed.planillas).slice(0, 120).forEach(([k, v]) => {
                        if (/^planilla_[^<>]{1,100}_\d{4}_\d{1,2}$/.test(k) && v && typeof v === 'object' && !Array.isArray(v)) {
                            const safeCells = {};
                            Object.entries(v).slice(0, 300).forEach(([ck, cv]) => {
                                if (/^\d{1,2}_\d{1,2}$/.test(ck)) {
                                    safeCells[ck] = String(cv || '').trim().slice(0, 120);
                                }
                            });
                            localStorage.setItem(k, JSON.stringify(safeCells));
                        }
                    });
                }

                const rawPrecarton = Array.isArray(parsed.precarton_registros)
                    ? parsed.precarton_registros
                    : (Array.isArray(parsed.precarton) ? parsed.precarton : null);
                if (rawPrecarton && Storage.savePrecartonRegistros) {
                    Storage.savePrecartonRegistros(rawPrecarton);
                }

                if (parsed.splashCover && Utils.AVAILABLE_SPLASH_COVERS && Utils.AVAILABLE_SPLASH_COVERS[parsed.splashCover]) {
                    Utils.setSplashCover(parsed.splashCover);
                }
            }

            const validos = [];
            rawEventos.forEach(item => {
                const v = Utils.validateServicioRecord(item);
                if (v.valid && v.record) {
                    const r = v.record;
                    validos.push({
                        title: `${r.policia}\n${r.empresa} (${Utils.formatearTurno(r.turno)})`,
                        start: r.fecha,
                        allDay: true,
                        backgroundColor: Utils.ensureDistinctEventColor ? Utils.ensureDistinctEventColor(coloresPolicia[r.policia], r.policia) : '#0d9488',
                        borderColor: 'transparent',
                        extendedProps: {
                            policia: r.policia, empresa: r.empresa, turno: r.turno,
                            cat: r.cat, cost: r.cost, h: r.h, vh: r.vh, detail: r.detail
                        }
                    });
                }
            });

            if (validos.length > 0 || Array.isArray(parsed) || Array.isArray(parsed.eventos)) {
                Storage.saveEventos(validos);
            }

            if (typeof document !== 'undefined') {
                initInputsTarifas();
                inicializarListasEntidades();
                cargarEstadoCuentaGmailUI();
                actualizarEstadoBaseDatosUI();
            }

            return {
                ok: true,
                countEventos: validos.length,
                restoredConfig,
                restoredPolicias,
                restoredEmpresas,
                message: `✅ Importación exitosa: ${validos.length} servicios restaurados en la Base Local`
            };
        } catch (err) {
            return {
                ok: false,
                countEventos: 0,
                restoredConfig: false,
                restoredPolicias: false,
                restoredEmpresas: false,
                message: "Error al leer el archivo alfas.json: verifique que sea un JSON válido"
            };
        }
    }

    /**
     * Copia y sube toda la base de datos local (TARIFAS, POLICIA, EMPRESAS y servicios)
     * hacia las 4 solapas ya creadas del archivo Google Sheets vinculado a la cuenta Gmail activa.
     * Se ejecuta automáticamente al importar `alfas.json` cuando hay un Gmail vinculado,
     * o de forma manual desde el botón "☁️ Subir Base Local a Google Sheets (4 Solapas)".
     * @param {{silentNoAccount?: boolean}} [opts]
     */
    async function subirBaseLocalCompletaAGoogleSheets({ silentNoAccount = false } = {}) {
        const hasCloud = CloudSync && typeof CloudSync.hasLinkedPersonalCloudAccount === 'function'
            ? CloudSync.hasLinkedPersonalCloudAccount()
            : false;

        if (!hasCloud) {
            if (!silentNoAccount) {
                mostrarNotificacion("Primero vincule su correo de Gmail en la parte superior para subir los datos a su Google Sheets", "var(--warning)");
            }
            return { ok: false, skippedNoAccount: true };
        }

        const btnSubir = document.getElementById("btnSubirBaseLocalANubeSheets");
        const boxProgreso = document.getElementById("progresoSubidaNubeSheets");
        const textoOriginalBtn = btnSubir ? btnSubir.textContent : "";

        if (btnSubir) {
            btnSubir.disabled = true;
            btnSubir.textContent = "⏳ Subiendo 5 solapas a Google Sheets...";
        }
        if (boxProgreso) {
            boxProgreso.style.display = "block";
            boxProgreso.classList.remove("display-none", "is-done", "is-error");
            boxProgreso.classList.add("is-uploading");
            boxProgreso.textContent = "☁️ Preparando copia de seguridad local hacia las 5 solapas de tu Google Sheets...";
            if (typeof boxProgreso.scrollIntoView === 'function') {
                boxProgreso.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }

        const evs = safeParse("eventos", []);
        const precartonRegs = Storage.loadPrecartonRegistros ? Storage.loadPrecartonRegistros() : safeParse("precarton_registros", []);
        const res = await CloudSync.subirSnapshotCompletoAGoogleSheets({
            config,
            policias,
            empresas,
            eventos: Array.isArray(evs) ? evs : [],
            precarton: Array.isArray(precartonRegs) ? precartonRegs : [],
            onProgress: (info) => {
                if (boxProgreso && info && info.message) {
                    boxProgreso.classList.remove("is-done", "is-error");
                    boxProgreso.classList.add("is-uploading");
                    boxProgreso.textContent = info.message;
                }
            }
        });

        if (btnSubir) {
            btnSubir.disabled = false;
            btnSubir.textContent = textoOriginalBtn || "☁️ Subir Base Local a Google Sheets (5 Solapas)";
        }

        if (res && res.ok) {
            if (boxProgreso) {
                boxProgreso.classList.remove("is-uploading", "is-error");
                boxProgreso.classList.add("is-done");
                boxProgreso.textContent = res.message;
            }
            cargarEstadoCuentaGmailUI();
            actualizarEstadoBaseDatosUI();
            mostrarNotificacion(res.message, "var(--secondary)");
        } else {
            if (boxProgreso) {
                boxProgreso.classList.remove("is-uploading", "is-done");
                boxProgreso.classList.add("is-error");
                boxProgreso.textContent = (res && res.message) || "No se pudo completar la subida a Google Sheets";
            }
            mostrarNotificacion((res && res.message) || "Error al subir datos a Google Sheets", "var(--danger)");
        }

        return res;
    }

    function cargarAlfasJSONConfig(evt) {
        const inputEl = (evt && evt.target) ? evt.target : document.getElementById("importarJson");
        const file = (inputEl && inputEl.files) ? inputEl.files[0] : null;
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async function (e) {
            const res = parseAndRestoreAlfasJson(e.target.result);
            mostrarNotificacion(res.message, res.ok ? "var(--secondary)" : "var(--danger)");
            if (inputEl) inputEl.value = "";
            if (res.ok && CloudSync && typeof CloudSync.hasLinkedPersonalCloudAccount === 'function' && CloudSync.hasLinkedPersonalCloudAccount()) {
                await subirBaseLocalCompletaAGoogleSheets({ silentNoAccount: true });
            }
        };
        reader.onerror = function () {
            mostrarNotificacion("No se pudo leer el archivo seleccionado", "var(--danger)");
            if (inputEl) inputEl.value = "";
        };
        reader.readAsText(file, "UTF-8");
    }

    function abrirSelectorImportarJSON() {
        const inputEl = document.getElementById("importarJson");
        if (inputEl) {
            inputEl.value = "";
            inputEl.click();
        }
    }

    async function restaurarDesdeTextoJSONDirecto() {
        const txtDirect = document.getElementById("textareaRespaldoJsonDirecto");
        if (!txtDirect || !txtDirect.value.trim()) {
            return mostrarNotificacion("Pegue el contenido de alfas.json en el cuadro primero", "var(--warning)");
        }
        const res = parseAndRestoreAlfasJson(txtDirect.value);
        mostrarNotificacion(res.message, res.ok ? "var(--secondary)" : "var(--danger)");
        if (res.ok && CloudSync && typeof CloudSync.hasLinkedPersonalCloudAccount === 'function' && CloudSync.hasLinkedPersonalCloudAccount()) {
            await subirBaseLocalCompletaAGoogleSheets({ silentNoAccount: true });
        }
    }

    function toggleBoxRespaldoDirecto() {
        const box = document.getElementById("boxRespaldoJsonDirecto");
        const txt = document.getElementById("textareaRespaldoJsonDirecto");
        if (!box) return;
        const wasHidden = box.classList.contains("display-none");
        if (wasHidden) {
            const { jsonString } = buildAlfasBackupPayload();
            if (txt) txt.value = jsonString;
            box.classList.remove("display-none");
        } else {
            box.classList.add("display-none");
        }
    }

    async function sincronizarDesdeSheets() {
        mostrarNotificacion("Leyendo servicios desde Google Sheets...", "var(--primary)");
        const data = await CloudSync.obtenerServiciosCloud();
        if (Array.isArray(data) && data.length > 0) {
            const validos = [];
            data.forEach(item => {
                const v = Utils.validateServicioRecord(item);
                if (v.valid && v.record) {
                    const r = v.record;
                    validos.push({
                        title: `${r.policia}\n${r.empresa} (${Utils.formatearTurno(r.turno)})`,
                        start: r.fecha,
                        allDay: true,
                        backgroundColor: Utils.ensureDistinctEventColor ? Utils.ensureDistinctEventColor(coloresPolicia[r.policia], r.policia) : '#0d9488',
                        borderColor: 'transparent',
                        extendedProps: {
                            policia: r.policia, empresa: r.empresa, turno: r.turno,
                            cat: r.cat, cost: r.cost, h: r.h, vh: r.vh, detail: r.detail
                        }
                    });
                }
            });
            Storage.saveEventos(validos);
            mostrarNotificacion(`${validos.length} registros sincronizados desde Google Sheets`, "var(--secondary)");
        } else {
            mostrarNotificacion("Usando datos almacenados en Base Local", "var(--warning)");
        }
        actualizarEstadoBaseDatosUI();
    }

    function actualizarEstadoBaseDatosUI() {
        if (Database && typeof Database.getDatabaseStatus === 'function') {
            const status = Database.getDatabaseStatus();
            const badgeEngine = document.getElementById("dbEngineBadge");
            const badgeOutbox = document.getElementById("dbOutboxBadge");
            if (badgeEngine) {
                const labelMap = {
                    "capacitor-sqlite-native": "SQLite APK",
                    "indexeddb-sql-mirror": "SQLite/IndexedDB",
                    "localstorage-mirror": "Base Local",
                    "memory-localstorage": "SQLite/Local"
                };
                badgeEngine.textContent = labelMap[status.engine] || "SQLite/Local";
            }
            if (badgeOutbox) {
                const hasPersonalCloud = CloudSync && typeof CloudSync.hasLinkedPersonalCloudAccount === 'function'
                    ? CloudSync.hasLinkedPersonalCloudAccount()
                    : false;
                if (!hasPersonalCloud) {
                    badgeOutbox.textContent = "Modo Local (Sin Nube)";
                } else {
                    badgeOutbox.textContent = status.pendingOutboxCount > 0
                        ? `${status.pendingOutboxCount} en cola`
                        : "Sincronizado con Sheets";
                }
            }
        }

        const notifBadge = document.getElementById("notifStatusBadge");
        if (notifBadge && Notifications && typeof Notifications.getNotificationEngineStatus === 'function') {
            const nStatus = Notifications.getNotificationEngineStatus();
            notifBadge.textContent = nStatus.permissionGranted
                ? "🔔 Alertas Activas (1m + 24h)"
                : "🔕 Alertas: Pendiente";
            notifBadge.className = nStatus.permissionGranted ? "badge badge-a" : "badge badge-bp";
        }
    }

    function actualizarVersionGitAcercaDeUI() {
        const lbl = document.getElementById("lblAcercaDeGitVersion");
        if (!lbl) return;
        const info = (typeof window !== 'undefined' && window.AlfaBuildInfo) ? window.AlfaBuildInfo : null;
        if (info && info.displayVersion) {
            lbl.textContent = info.displayVersion;
        }
    }

    function abrirModalAcercaDe() {
        actualizarVersionGitAcercaDeUI();
        const modal = document.getElementById("modalAcercaDeAlfas");
        if (modal) modal.style.display = "flex";
    }

    function cerrarModalAcercaDe(evt) {
        if (evt && evt.target && evt.target.id !== "modalAcercaDeAlfas") return;
        const modal = document.getElementById("modalAcercaDeAlfas");
        if (modal) modal.style.display = "none";
    }

    function init() {
        if (typeof document === 'undefined') return;
        actualizarVersionGitAcercaDeUI();
        const activeTheme = Utils.applyTheme(Utils.getSavedTheme());
        actualizarBotonesTemaUI(activeTheme);
        const savedCover = Utils.getSavedSplashCover();
        if (Utils.applySplashCoverIconTheme) {
            Utils.applySplashCoverIconTheme(savedCover);
        }
        actualizarTarjetasPortadaUI(savedCover);
        // Todas las opciones numeradas de Configuraciones inician contraídas por defecto
        contraerTodasLasSeccionesConfig();
        initInputsTarifas();
        inicializarListasEntidades();
        cargarEstadoCuentaGmailUI();
        actualizarEstadoBaseDatosUI();

        // Si se llega desde el cartel de primer inicio (onboarding=1) o con una sección solicitada (?section=1), expandirla automáticamente
        if (typeof window !== 'undefined' && window.location) {
            const params = new URLSearchParams(window.location.search || "");
            const isOnboarding = params.get("onboarding") === "1";
            const requestedSection = params.get("section");
            if (isOnboarding || requestedSection) {
                const secNum = Number(requestedSection || 1);
                if (Number.isFinite(secNum) && secNum >= 1 && secNum <= 5) {
                    toggleSeccionConfig(secNum);
                }
                if (isOnboarding) {
                    if (typeof localStorage !== 'undefined') {
                        try { localStorage.setItem(FIRST_RUN_ONBOARDING_KEY, 'true'); } catch (_) {}
                    }
                    setTimeout(() => {
                        const inputNuevo = document.getElementById("inputNuevoPoliciaTitularGmail");
                        if (inputNuevo) {
                            inputNuevo.focus();
                            if (typeof inputNuevo.scrollIntoView === 'function') {
                                inputNuevo.scrollIntoView({ behavior: "smooth", block: "center" });
                            }
                        }
                    }, 180);
                    mostrarNotificacion("👤 Paso inicial: cree su Usuario Titular (obligatorio) y opcionalmente vincule su Gmail", "var(--primary)");
                }
            }
        }
    }

    if (typeof window !== 'undefined') {
        window.toggleSeccionConfig = toggleSeccionConfig;
        window.contraerTodasLasSeccionesConfig = contraerTodasLasSeccionesConfig;
        window.seleccionarTemaApp = seleccionarTemaApp;
        window.seleccionarPortadaApp = seleccionarPortadaApp;
        window.previsualizarPortadaActiva = previsualizarPortadaActiva;
        window.cerrarPreviewPortada = cerrarPreviewPortada;
        window.guardarConfiguracionTarifas = guardarConfiguracionTarifas;
        window.guardarSoloUsuarioTitularLocal = guardarSoloUsuarioTitularLocal;
        window.vincularRastrearYChequearServidorUnificado = vincularRastrearYChequearServidorUnificado;
        window.vincularCuentaGmailYCrearSheet = vincularCuentaGmailYCrearSheet;
        window.autenticarYOtorgarPermisosGoogleSheets = autenticarYOtorgarPermisosGoogleSheets;
        window.ejecutarRastreoYDiagnosticoRealSheet = ejecutarRastreoYDiagnosticoRealSheet;
        window.copiarCodigoAppsScriptAutoCreacion = copiarCodigoAppsScriptAutoCreacion;
        window.verificarYCrearEstructuraSheetGmail = verificarYCrearEstructuraSheetGmail;
        window.exportarYGuardarArchivoGoogleSheets4Solapas = exportarYGuardarArchivoGoogleSheets4Solapas;
        window.guardarUrlDirectaGoogleSheet = guardarUrlDirectaGoogleSheet;
        window.abrirArchivoEnGoogleDrive = abrirArchivoEnGoogleDrive;
        window.onCambioSelectorPoliciaTitular = onCambioSelectorPoliciaTitular;
        window.desvincularCuentaGmail = desvincularCuentaGmail;
        window.activarYProbarNotificaciones = activarYProbarNotificaciones;
        window.agregarPolicia = agregarPolicia;
        window.modificarPolicia = modificarPolicia;
        window.eliminarPolicia = eliminarPolicia;
        window.agregarEmpresa = agregarEmpresa;
        window.verTurnosEmpresa = verTurnosEmpresa;
        window.modificarEmpresa = modificarEmpresa;
        window.eliminarEmpresa = eliminarEmpresa;
        window.descargarRespaldoJSON = descargarRespaldoJSON;
        window.cargarAlfasJSONConfig = cargarAlfasJSONConfig;
        window.abrirSelectorImportarJSON = abrirSelectorImportarJSON;
        window.restaurarDesdeTextoJSONDirecto = restaurarDesdeTextoJSONDirecto;
        window.toggleBoxRespaldoDirecto = toggleBoxRespaldoDirecto;
        window.subirBaseLocalCompletaAGoogleSheets = subirBaseLocalCompletaAGoogleSheets;
        window.sincronizarDesdeSheets = sincronizarDesdeSheets;
        window.abrirModalAcercaDe = abrirModalAcercaDe;
        window.cerrarModalAcercaDe = cerrarModalAcercaDe;
        document.addEventListener('DOMContentLoaded', init);
    }

    return {
        toggleSeccionConfig,
        contraerTodasLasSeccionesConfig,
        seleccionarTemaApp,
        seleccionarPortadaApp,
        vincularRastrearYChequearServidorUnificado,
        vincularCuentaGmailYCrearSheet,
        autenticarYOtorgarPermisosGoogleSheets,
        ejecutarRastreoYDiagnosticoRealSheet,
        copiarCodigoAppsScriptAutoCreacion,
        verificarYCrearEstructuraSheetGmail,
        buildFourTabsWorkbookMatrices,
        exportarYGuardarArchivoGoogleSheets4Solapas,
        guardarUrlDirectaGoogleSheet,
        abrirArchivoEnGoogleDrive,
        ensureTitularPoliceOnGmailLink,
        guardarSoloUsuarioTitularLocal,
        guardarConfiguracionTarifas,
        recalcularEventosGuardados,
        buildAlfasBackupPayload,
        descargarRespaldoJSON,
        parseAndRestoreAlfasJson,
        subirBaseLocalCompletaAGoogleSheets
    };
}));
