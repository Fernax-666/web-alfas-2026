/**
 * @file services.test.js
 * @description Suite de Pruebas Unitarias e Integración V16 para Alfas (Gestión de Servicios Adicionales).
 * Verifica:
 *  1. Nombre oficial de la APK e ícono Android = "Alfas" (capacitor.config.json, manifest.webmanifest y workflow Android).
 *  2. Desvinculación total de la base de datos madre `alfas_rec.gsheet` y arranque limpio desde cero (0 policías, 0 empresas, 0 turnos, tarifas en 0).
 *  3. Actualización de Montos (Tarifas): Recalcula únicamente el mes en curso y meses siguientes cargados SIN sobrescribir nunca meses anteriores.
 *  4. Botón Unificado en 3. Base de Datos Local, Nube Gmail y Notificaciones (`vincularRastrearYChequearServidorUnificado`) y eliminación del botón `.xlsx`.
 *  5. Regla de Alarma de Notificaciones (1 minuto antes del ingreso y 1 minuto antes del cierre del servicio adicional, incluyendo división 22:00-23:59 y 00:00-06:00).
 *  6. Etiquetas de estado compactas, Gestión de Empresas con lista primero y cero estilos inline / errores de lint.
 */

const fs = require('fs');
const path = require('path');
const {
    escapeHTML,
    sanitizeForSpreadsheet
} = require('../js/utils/helpers.js');
const CloudSync = require('../js/services/cloudSync.js');
const Notifications = require('../js/services/notifications.js');
const Storage = require('../js/services/storage.js');
const Scripts = require('../js/scripts.js');
const Precarton = require('../js/precarton.js');
const Configuraciones = require('../js/configuraciones.js');
const { buildWebDir } = require('../scripts/build-apk-assets.js');

async function runTestSuite() {
    let passed = 0;
    let failed = 0;

    function assertEqual(actual, expected, testName) {
        if (JSON.stringify(actual) === JSON.stringify(expected)) {
            console.log(`[PASS] ${testName}`);
            passed++;
        } else {
            console.error(`[FAIL] ${testName}: Esperado ${JSON.stringify(expected)}, Obtenido ${JSON.stringify(actual)}`);
            failed++;
        }
    }

    console.log("=== INICIANDO SUITE DE PRUEBAS INTEGRAL V16 (APK ALFAS DESDE CERO + DESVINCULACIÓN ALFAS_REC) ===");

    // 1. Seguridad base
    assertEqual(escapeHTML('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;', "Sanitización XSS básica");
    assertEqual(sanitizeForSpreadsheet('=CMD("calc")'), "'=CMD(\"calc\")", "Bloqueo de fórmula =CMD()");

    // 2. Verificación de Bundle Web Capacitor (www/) y nombre oficial "Alfas" en APK
    buildWebDir();
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    const configHtml = fs.readFileSync(path.resolve(__dirname, '../Configuraciones.html'), 'utf8');
    const precartonHtml = fs.readFileSync(path.resolve(__dirname, '../Precarton_Adcionales.html'), 'utf8');
    const stylesCss = fs.readFileSync(path.resolve(__dirname, '../css/styles.css'), 'utf8');
    const capConfig = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../capacitor.config.json'), 'utf8'));
    const webManifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../manifest.webmanifest'), 'utf8'));
    const workflowYml = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/build-android-apk.yml'), 'utf8');
    const configJs = fs.readFileSync(path.resolve(__dirname, '../js/configuraciones.js'), 'utf8');
    const cloudSyncJs = fs.readFileSync(path.resolve(__dirname, '../js/services/cloudSync.js'), 'utf8');

    assertEqual(capConfig.appName, "Alfas", "capacitor.config.json establece el nombre de la APK instalada en 'Alfas'");
    assertEqual(webManifest.name === "Alfas" && webManifest.short_name === "Alfas", true, "manifest.webmanifest define el nombre corto y principal en 'Alfas'");
    assertEqual(workflowYml.includes('<string name="app_name">Alfas</string>'), true, "El workflow de compilación Android fija el nombre del ícono en 'Alfas'");

    // 3. Arranque limpio desde cero (0 policías, 0 empresas, 0 turnos), tarifas vigentes actualizadas y desvinculación total de alfas_rec.gsheet
    assertEqual(Storage.defaultPolicias, [], "Arranque desde cero: 0 policías precargados por defecto");
    assertEqual(Storage.defaultEmpresas, {}, "Arranque desde cero: 0 empresas precargadas por defecto");
    assertEqual(
        Storage.defaultConfig,
        { A: 15427.35, AP: 17475.92, B: 17475.92, BP: 19279.49, E: 12163.40, HE: 6703.58, HO: 9385.01 },
        "Tarifas por defecto actualizadas a los montos vigentes (A: 15427.35, AP: 17475.92, B: 17475.92, BP: 19279.49, E: 12163.40, HE: 6703.58, HO: 9385.01)"
    );
    assertEqual(Scripts.defaultEventos, [], "Arranque desde cero: 0 turnos precargados en el calendario");
    assertEqual(CloudSync.hasLinkedPersonalCloudAccount(), false, "Sin correo vinculado, la app inicia desvinculada de la nube");
    const cloudInitial = await CloudSync.obtenerServiciosCloud();
    assertEqual(cloudInitial, null, "obtenerServiciosCloud() no descarga nada de la base madre cuando no hay Gmail personal vinculado");
    assertEqual(
        /alfas_rec/i.test(cloudSyncJs) || /alfas_rec/i.test(configJs) || /alfas_rec/i.test(configHtml),
        false,
        "No existen referencias activas a la base de datos madre alfas_rec.gsheet en la app"
    );

    // 4. Regla de Actualización de Montos: Solo Mes en Curso y Mes Siguiente, sin sobrescribir meses anteriores
    const mockEvents = [
        {
            start: "2026-10-15",
            extendedProps: { policia: "Efectivo Demo", empresa: "EMPRESA DEMO", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        },
        {
            start: "2026-11-10",
            extendedProps: { policia: "Efectivo Demo", empresa: "EMPRESA DEMO", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        },
        {
            start: "2026-12-05",
            extendedProps: { policia: "Efectivo Demo", empresa: "EMPRESA DEMO", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        }
    ];
    const recalcRes = Configuraciones.recalcularEventosGuardados("2026-11", mockEvents, { A: 15000, AP: 18000 });
    assertEqual(recalcRes.currentYM, "2026-11", "recalcularEventosGuardados identifica el mes en curso 2026-11");
    assertEqual(recalcRes.preservedPastCount, 1, "recalcularEventosGuardados protege los turnos de meses anteriores (2026-10) sin sobrescribirlos");
    assertEqual(recalcRes.updatedCount, 2, "recalcularEventosGuardados actualiza los turnos del mes en curso (2026-11) y del mes siguiente cargado (2026-12)");
    assertEqual(recalcRes.updatedMonths, ["2026-11", "2026-12"], "Los meses recalculados son únicamente el mes en curso y el mes siguiente");
    assertEqual(mockEvents[0].extendedProps.cost, 80000, "El costo histórico del mes anterior (2026-10) permanece intacto en $80.000");
    assertEqual(mockEvents[1].extendedProps.cost === 120000 && mockEvents[2].extendedProps.cost === 120000, true, "Los costos del mes en curso (2026-11) y mes siguiente (2026-12) se actualizaron a $120.000");

    // 5. Sección 3: Un solo botón unificado, botón manual de subida de alfas.json a Google Sheets (4 solapas) y eliminación del botón .xlsx
    assertEqual(
        configHtml.includes('id="btnUnificadoGmailCloud"') &&
        configHtml.includes('vincularRastrearYChequearServidorUnificado()'),
        true,
        "Configuraciones.html utiliza un único botón unificado para Vinculación, Rastrear/Verificar y Chequear Servidor"
    );
    assertEqual(
        configHtml.includes('id="btnSubirBaseLocalANubeSheets"') &&
        configHtml.includes('subirBaseLocalCompletaAGoogleSheets()') &&
        configHtml.includes('id="progresoSubidaNubeSheets"'),
        true,
        "Configuraciones.html incluye el botón manual y barra de progreso para subir el backup local/alfas.json a las 4 solapas de Google Sheets"
    );
    assertEqual(typeof CloudSync.subirSnapshotCompletoAGoogleSheets, 'function', "CloudSync expone subirSnapshotCompletoAGoogleSheets para copiar y subir las 4 solapas a la nube");
    const uploadNoAcc = await CloudSync.subirSnapshotCompletoAGoogleSheets({ config: { A: 15000 }, policias: [], empresas: {}, eventos: [] });
    assertEqual(uploadNoAcc.ok, false, "subirSnapshotCompletoAGoogleSheets exige cuenta Gmail vinculada y nunca escribe en ninguna base madre");
    assertEqual(
        CloudSync.buildServicioCloudKey({ start: "2026-11-27", extendedProps: { empresa: "PALADINI", policia: "Olivera Fernando", turno: "07-15" } }),
        "2026-11-27__PALADINI__OLIVERA FERNANDO__07-15",
        "buildServicioCloudKey normaliza correctamente la clave de servicio para evitar duplicados al subir alfas.json"
    );
    assertEqual(
        configHtml.includes('id="btnExportarArchivoSheetDrive"') ||
        configHtml.includes('exportarYGuardarArchivoGoogleSheets4Solapas()'),
        false,
        "Configuraciones.html eliminó el botón Crear y Subir Archivo .xlsx"
    );

    // 6. Regla de Alarmas 1 Minuto Antes de Ingreso y Fin de Servicio Adicional
    assertEqual(
        Notifications.MSG_ALARMA_INGRESO_SVC,
        "recuerda de agendarte por la aplicacion de adicionales (foto)",
        "Mensaje oficial 1 minuto antes de ingresar al servicio adicional"
    );
    assertEqual(
        Notifications.MSG_ALARMA_CIERRE_SVC,
        "recuerda de cerrar la aplicación de adicionales (foto)",
        "Mensaje oficial 1 minuto antes de terminar el servicio adicional"
    );

    const w0715 = Notifications.parseShiftAlarmWindows("2026-11-27", "07:00hs a 15:00hs");
    assertEqual(w0715.length === 1 && w0715[0].ingresoHHMM === "06:59" && w0715[0].cierreHHMM === "14:59", true, "Horario 07:00hs a 15:00hs genera alarmas a las 06:59 y 14:59");

    const w1523 = Notifications.parseShiftAlarmWindows("2026-11-27", "15:00hs a 23:00hs");
    assertEqual(w1523.length === 1 && w1523[0].ingresoHHMM === "14:59" && w1523[0].cierreHHMM === "22:59", true, "Horario 15:00hs a 23:00hs genera alarmas a las 14:59 y 22:59");

    const w2307 = Notifications.parseShiftAlarmWindows("2026-11-27", "23:00hs a 07:00hs");
    assertEqual(
        w2307.length === 1 &&
        w2307[0].ingresoHHMM === "22:59" &&
        w2307[0].cierreHHMM === "06:59" &&
        w2307[0].cierreAlarmAt.getDate() === 28,
        true,
        "Horario 23:00hs a 07:00hs genera alarma de ingreso 22:59 y cierre 06:59 del día siguiente"
    );

    const w0614 = Notifications.parseShiftAlarmWindows("2026-11-27", "de 06:00hs a 14:00hs");
    assertEqual(w0614.length === 1 && w0614[0].ingresoHHMM === "05:59" && w0614[0].cierreHHMM === "13:59", true, "Horario 06:00hs a 14:00hs genera alarmas a las 05:59 y 13:59");

    const w1422 = Notifications.parseShiftAlarmWindows("2026-11-27", "14:00hs a 22:00hs");
    assertEqual(w1422.length === 1 && w1422[0].ingresoHHMM === "13:59" && w1422[0].cierreHHMM === "21:59", true, "Horario 14:00hs a 22:00hs genera alarmas a las 13:59 y 21:59");

    const w2206 = Notifications.parseShiftAlarmWindows("2026-11-27", "22:00hs a 06:00hs");
    assertEqual(w2206.length, 2, "Horario 22:00hs a 06:00hs se divide exactamente en dos tramos (22:00 a 23:59 y 00:00 a 06:00)");
    assertEqual(
        w2206[0].ingresoHHMM === "21:59" && w2206[0].cierreHHMM === "23:58",
        true,
        "Tramo 1 (22:00hs a 23:59hs) genera alarma de ingreso 21:59 y alarma de cierre 23:58"
    );
    assertEqual(
        w2206[1].ingresoHHMM === "23:59" && w2206[1].cierreHHMM === "05:59" && w2206[1].cierreAlarmAt.getDate() === 28,
        true,
        "Tramo 2 (00:00hs a 06:00hs) genera alarma de ingreso 23:59 y alarma de cierre 05:59 del día siguiente"
    );

    // 7. UI, accesibilidad, orden de Gestión de Empresas y cero estilos inline en HTML
    assertEqual(
        stylesCss.includes('.system-status-bar .badge') &&
        stylesCss.includes('max-width: calc(25% - 4px)'),
        true,
        "CSS de .system-status-bar organiza hasta 4 etiquetas por línea en 1-2 líneas compactas"
    );
    const hasObsoleteButtonRefs = /Botón\s+[346]\b/.test(configHtml) || /Botón\s+[346]\b/.test(configJs) || /Botón\s+[346]\b/.test(cloudSyncJs);
    assertEqual(hasObsoleteButtonRefs, false, "Los textos de rastreo y ayuda no mencionan botones eliminados (Botón 3, Botón 4 ni Botón 6)");
    assertEqual(
        configHtml.indexOf('id="btnUnificadoGmailCloud"') < configHtml.indexOf('id="btnSubirBaseLocalANubeSheets"') &&
        configHtml.indexOf('id="btnSubirBaseLocalANubeSheets"') < configHtml.indexOf('activarYProbarNotificaciones()'),
        true,
        "En Sección 3: primero bloque Gmail, debajo los botones de Base de Datos/JSON y por último Notificaciones"
    );
    assertEqual(
        configHtml.includes('id="btnAcercaDeAlfas"') &&
        configHtml.includes('id="modalAcercaDeAlfas"') &&
        configHtml.includes('Desarrollado por Fernando Olivera 2026') &&
        configHtml.indexOf('id="btnAcercaDeAlfas"') > configHtml.indexOf('id="btnAgregarEmpresa"'),
        true,
        "Configuraciones.html incluye el ícono Acerca de ('Desarrollado por Fernando Olivera 2026') debajo de las 5 secciones contraídas"
    );
    assertEqual(
        configHtml.indexOf('id="listaEmpresas"') > -1 &&
        configHtml.indexOf('id="nuevoEmpresa"') > -1 &&
        configHtml.indexOf('id="listaEmpresas"') < configHtml.indexOf('id="nuevoEmpresa"'),
        true,
        "En 5. Gestión de Empresas se muestran primero las Empresas Registradas y luego el formulario"
    );
    assertEqual(
        /\sstyle=/.test(indexHtml) || /\sstyle=/.test(configHtml) || /\sstyle=/.test(precartonHtml),
        false,
        "Los 3 archivos HTML operan con 0 estilos inline (no-inline-styles)"
    );
    assertEqual(indexHtml.includes('<th>Acción</th>'), false, "Solapa Historial mantiene únicamente las 5 columnas sin columna Acción");
    assertEqual(indexHtml.includes('id="filtroMesHorariosDashboard"') && indexHtml.includes('id="filtroEmpresaHorariosDashboard"'), true, "Gráfico 1 de Grupos Horarios incluye filtros de Mes y Empresa");
    assertEqual(configHtml.includes('accordion-card active'), false, "Todas las secciones numeradas de Configuraciones inician contraídas por defecto");

    // 8. Solapa PRECARTON (compañeros no titulares en gris claro en el calendario sin alterar KPIs del titular)
    const gasCode = fs.readFileSync(path.resolve(__dirname, '../bdd/GoogleAppsScript_AutoSheet.gs'), 'utf8');
    assertEqual(
        CloudSync.getEndpointUrl(),
        "https://script.google.com/macros/s/AKfycbxYadTyDEpH9iMY17jzNXBrZVmtZ5lVbfi3N9rsWmBwFV662bXdIFd1wvxDwdUo3wah/exec",
        "CloudSync apunta a la implementación ACTIVA (HTTP 200 — 3 dic 2026) con doGet/doPost y las 5 solapas (incl. PRECARTON)"
    );
    assertEqual(
        CloudSync.SHEET_STRUCTURE_SCHEMA.PRECARTON,
        ['Dia', 'Fecha', 'Empresa', 'Policia', 'Turno'],
        "SHEET_STRUCTURE_SCHEMA define la solapa PRECARTON con las 5 columnas exactas (Dia, Fecha, Empresa, Policia, Turno)"
    );
    assertEqual(
        gasCode.includes("action === 'syncPrecarton'") && gasCode.includes("action === 'getPrecarton'"),
        true,
        "GoogleAppsScript_AutoSheet.gs incluye soporte de lectura y escritura para la solapa PRECARTON"
    );
    assertEqual(
        Precarton.esPoliciaTitularDeCuenta("Olivera Fernando", "Olivera Fernando"),
        true,
        "Precartón reconoce al Policía Titular de la cuenta activa"
    );
    assertEqual(
        Precarton.esPoliciaTitularDeCuenta("Bracamonte Jonathan", "Olivera Fernando"),
        false,
        "Precartón separa al policía compañero no titular para guardarlo en la solapa PRECARTON"
    );
    const greyCalEvs = Scripts.buildPrecartonCalendarEvents([
        { dia: "Dom", fecha: "2026-12-06", empresa: "SIGLO21 (P3)", policia: "Bracamonte Jonathan", turno: "07-15" }
    ]);
    assertEqual(
        greyCalEvs.length === 1 &&
        greyCalEvs[0].backgroundColor === '#e2e8f0' &&
        greyCalEvs[0].extendedProps.isPrecartonOtro === true,
        true,
        "Los turnos de compañeros de PRECARTON se renderizan en el Calendario en color gris claro (#e2e8f0)"
    );
    const statsConGris = Scripts.computeWeekdayBarStats(
        [
            { start: "2026-12-06", extendedProps: { policia: "Olivera Fernando", empresa: "SIGLO21 (P3)", turno: "15-23", cost: 139807.36 } },
            ...greyCalEvs
        ],
        "2026-12",
        "2026"
    );
    assertEqual(
        statsConGris.totalTurnosMes === 1 && statsConGris.totalCostoMes === 139807.36,
        true,
        "Los turnos grises de PRECARTON no alteran los KPIs de turnos ni los montos del policía titular"
    );
    assertEqual(
        stylesCss.includes('.alfa-cal-event-card.alfa-cal-event-precarton-otro') &&
        stylesCss.includes('#e2e8f0'),
        true,
        "styles.css define la clase gris claro (.alfa-cal-event-precarton-otro) diferenciando a los compañeros del titular"
    );

    // 9. Historial filtrado por mes actual predefinido, botones centrados entre Calendario y Empresas, y botones del calendario más grandes en móvil
    const scriptsJs = fs.readFileSync(path.resolve(__dirname, '../js/scripts.js'), 'utf8');
    assertEqual(
        scriptsJs.includes("let _periodoRapidoHistorial = 'mensual';") &&
        indexHtml.includes('class="pill-btn active" data-period="mensual"'),
        true,
        "Solapa Historial inicia predefinida filtrando por el mes actual"
    );
    assertEqual(
        !indexHtml.includes('id="leyendaEmpresasCal"') &&
        indexHtml.includes('class="calendar-title-actions-row"') &&
        indexHtml.includes('class="cal-header-actions') &&
        indexHtml.indexOf('id="btnFabCapturaWhatsapp"') < indexHtml.indexOf('id="calendar"') &&
        indexHtml.indexOf('id="btnFabNuevoServicio"') < indexHtml.indexOf('id="calendar"') &&
        stylesCss.includes('.calendar-card .fc-scroller') &&
        stylesCss.includes('min-height: 0 !important;'),
        true,
        "En Agenda se eliminaron las referencias inferiores, el calendario se estira hasta abajo sin scroll y 📸/+ se reubicaron en la cabecera"
    );
    assertEqual(
        stylesCss.includes('min-height: 24px !important;') &&
        stylesCss.includes('font-size: 0.68rem !important;') &&
        stylesCss.includes('min-height: 30px !important;'),
        true,
        "Los botones de navegación del calendario (< > Hoy Mes Sem) y de acción tienen tamaño compacto en Agenda"
    );

    // 10. Proceso visual paso a paso al vincular Gmail y versión automática por Git en Acerca de Alfas
    const buildInfoMod = require('../js/utils/buildInfo.js');
    assertEqual(
        Boolean(buildInfoMod && buildInfoMod.gitRevision > 0 && buildInfoMod.gitCommit && buildInfoMod.displayVersion.includes('Git Rev. #')),
        true,
        "build-apk-assets.js genera automáticamente js/utils/buildInfo.js con la versión de cambios por Git"
    );
    assertEqual(
        configHtml.includes('id="modalProcesoVinculacionGmail"') &&
        configHtml.includes('id="barraProcesoVinculacionFill"') &&
        configHtml.includes('id="stepLink4"'),
        true,
        "Configuraciones.html muestra el modal visual de proceso en vivo (4 pasos) al vincular Gmail hasta mostrar el cuadro de activado"
    );
    assertEqual(
        configHtml.includes('id="lblAcercaDeGitVersion"') &&
        configHtml.includes('js/utils/buildInfo.js'),
        true,
        "Acerca de Alfas muestra dinámicamente la versión de cambios por Git"
    );

    // 11. Reordenamiento de Base de Datos Local/Gmail al #1 en Configuraciones y Cartel Único de Primer Inicio (APK)
    const configJsCode = fs.readFileSync(path.resolve(__dirname, '../js/configuraciones.js'), 'utf8');
    assertEqual(
        configHtml.indexOf('<span class="title-accent">1. Base de Datos Local</span>') > -1 &&
        configHtml.indexOf('<span class="title-accent">1. Base de Datos Local</span>') < configHtml.indexOf('<span class="title-accent">2. Tema Visual</span>') &&
        configHtml.indexOf('<span class="title-accent">2. Tema Visual</span>') < configHtml.indexOf('<span class="title-accent">3. Actualización de Montos</span>'),
        true,
        "En Configuraciones.html la sección 'Base de Datos Local, Nube Gmail y Notificaciones' ocupa la posición 1"
    );
    assertEqual(
        configHtml.includes('id="btnGuardarTitularLocal"') &&
        configHtml.includes('onclick="guardarSoloUsuarioTitularLocal()"') &&
        typeof Configuraciones.guardarSoloUsuarioTitularLocal === 'function',
        true,
        "Configuraciones permite guardar el Usuario Titular obligatorio localmente incluso sin vincular Gmail"
    );
    assertEqual(
        indexHtml.includes('id="modalBienvenidaPrimerInicio"') &&
        indexHtml.includes('onclick="irAConfiguracionPrimerInicio()"'),
        true,
        "index.html incluye el cartel informativo de primer inicio para crear Usuario Titular (obligatorio) y vincular Gmail"
    );
    const mockFreshStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
    assertEqual(
        Scripts.shouldShowFirstRunOnboarding(mockFreshStorage),
        true,
        "En el primer inicio tras instalar la APK (sin datos previos) debe mostrarse el cartel de bienvenida"
    );
    mockFreshStorage.setItem(Scripts.FIRST_RUN_ONBOARDING_KEY, 'true');
    assertEqual(
        Scripts.shouldShowFirstRunOnboarding(mockFreshStorage),
        false,
        "El cartel de primer inicio se muestra por única vez y no reaparece una vez aceptado"
    );
    assertEqual(
        configJsCode.includes('params.get("onboarding") === "1"') &&
        scriptsJs.includes("Configuraciones.html?onboarding=1&section=1"),
        true,
        "Al aceptar el cartel de primer inicio se redirige a Configuraciones y se expande automáticamente la sección 1"
    );
    assertEqual(
        !/\sstyle\s*=/i.test(indexHtml) && !/\sstyle\s*=/i.test(configHtml) && !/\sstyle\s*=/i.test(precartonHtml),
        true,
        "Cero estilos inline (no-inline-styles) en index.html, Configuraciones.html y Precarton_Adcionales.html"
    );

    assertEqual(
        configHtml.includes('<h4 class="gmail-trace-title">🔎 Resultado del Rastreo:</h4>') &&
        configJsCode.includes('class="gmail-trace-list"') &&
        !configJsCode.includes('¿Dónde está') &&
        !configJsCode.includes('¿Dónde se están guardando') &&
        !configJsCode.includes('Último turno leído desde Google Sheets') &&
        cloudSyncJs.includes('ACTIVA - (${remoteTurnosCount} turnos en tu planilla personal)'),
        true,
        "El panel de Resultado del Rastreo muestra un resumen directo de los procesos chequeados sin preguntas"
    );

    // 12. Diagnóstico honesto ante error HTTP 404 y migración automática de URL caída
    const origFetch = global.fetch;
    try {
        global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
        const diag404 = await CloudSync.rastrearYVerificarUbicacionRealArchivoCloud({ email: "prueba.test@gmail.com" });
        assertEqual(
            diag404.remoteSheetReachable === false &&
            diag404.newFileCreatedInDrive === false &&
            diag404.connectionError === "HTTP 404" &&
            diag404.tabsStatus.POLICIA === "Sin conexión (Base Local)" &&
            diag404.tabsStatus.servicios.includes("Sin conexión"),
            true,
            "Si el servidor Google Sheets responde HTTP 404, el rastreo informa Sin conexión sin falsos positivos de SINCRONIZADA"
        );
    } finally {
        global.fetch = origFetch;
    }

    // 13. Soporte completo de solapa PRECARTON en doPost/doGet, alfas.json y diagnóstico de 5 solapas
    const gasCodeUpdated = fs.readFileSync(path.resolve(__dirname, '../bdd/GoogleAppsScript_AutoSheet.gs'), 'utf8');
    assertEqual(
        gasCodeUpdated.includes('function doPost(e)') &&
        gasCodeUpdated.includes('function handleRequest(payload, params)') &&
        cloudSyncJs.includes('method: "POST"') &&
        configJsCode.includes('precarton_registros') &&
        configJsCode.includes('Estado de Estructura de las 5 Solapas en Google Sheets:'),
        true,
        "PRECARTON soporta envío POST (sin límite de URL), respaldo/restauración en alfas.json y verificación de 5 solapas"
    );

    // 14. Prevención de duplicación de turnos nocturnos ("23-07", "22-06") convertidos a fecha ISO por Google Sheets
    const HelpersMod = require('../js/utils/helpers.js');
    assertEqual(
        HelpersMod.normalizeTurnoValue("2026-07-23T03:00:00.000Z") === "23-07" &&
        HelpersMod.normalizeTurnoValue("2026-06-22T03:00:00.000Z") === "22-06" &&
        HelpersMod.normalizeTurnoValue("'23-07") === "23-07" &&
        HelpersMod.formatearTurnoCorto("2026-07-23T03:00:00.000Z") === "23-07hs",
        true,
        "normalizeTurnoValue recupera turnos nocturnos convertidos en fecha ISO por Google Sheets ('23-07', '22-06') y elimina apóstrofes"
    );
    const dedupNightEvs = Scripts.buildPrecartonCalendarEvents([
        { dia: "Mar", fecha: "2026-12-01", empresa: "SIGLO21 (P3)", policia: "Bracamonte Jonathan", turno: "2026-07-23T03:00:00.000Z" },
        { dia: "Mar", fecha: "2026-12-01", empresa: "SIGLO21 (P3)", policia: "Bracamonte Jonathan", turno: "23-07" }
    ]);
    assertEqual(
        dedupNightEvs.length === 1 && dedupNightEvs[0].extendedProps.turno === "23-07",
        true,
        "buildPrecartonCalendarEvents deduplica el turno nocturno 23-07 evitando que aparezca repetido como 2026-07hs y 23-07hs"
    );

    // 15. Navegación Local-First instantánea entre solapas (sin consultar Google Sheets en cada cambio de solapa)
    const nowDemo = 1796410000000;
    const mockSyncStore = {
        _d: { [Scripts.CLOUD_LAST_PULL_TS_KEY]: String(nowDemo - 5 * 60 * 1000) },
        getItem(k) { return this._d[k] || null; }
    };
    assertEqual(
        Scripts.shouldAutoSyncCloudNow({ force: false, storageOverride: mockSyncStore, nowMs: nowDemo, hasLocalData: true }),
        false,
        "Local-First: al cambiar de solapa con datos locales recientes (< 30 min) NO consulta Google Sheets"
    );
    assertEqual(
        Scripts.shouldAutoSyncCloudNow({ force: false, storageOverride: mockSyncStore, nowMs: nowDemo + Scripts.CLOUD_PERIODIC_PULL_INTERVAL_MS, hasLocalData: true }),
        true,
        "Local-First: vencido el intervalo periódico (30 min) habilita la actualización automática desde Google Sheets"
    );
    assertEqual(
        Scripts.shouldAutoSyncCloudNow({ force: true, storageOverride: mockSyncStore, nowMs: nowDemo, hasLocalData: true }),
        true,
        "Local-First: la sincronización manual (force: true) siempre permite consultar Google Sheets al instante"
    );
    const precartonJsCode = fs.readFileSync(path.resolve(__dirname, '../js/precarton.js'), 'utf8');
    assertEqual(
        !precartonJsCode.includes('CloudSync.sincronizarPoliciasCloud(policias);') &&
        precartonJsCode.includes('_precartonCloudSyncTimer'),
        true,
        "Precartón no llama a Google Sheets al abrir la solapa y aplica debounce al editar celdas"
    );

    assertEqual(
        !indexHtml.includes('id="leyendaEmpresasCal"') &&
        !stylesCss.includes('.cal-company-legend-bottom') &&
        stylesCss.includes('.calendar-card.cal-ultra-dense') &&
        scriptsJs.includes('function autoFitCalendarNoScroll()'),
        true,
        "Referencias eliminadas por completo y auto-ajuste de densidad (autoFitCalendarNoScroll) activo para que entren todas las semanas sin scroll ni cortes"
    );

    // 16. Banner rojo grande de progreso de subida a Google Sheets (Imagen 1) y Modal de Detalle del Día en Agenda (Imagen 2)
    assertEqual(
        configHtml.includes('id="progresoSubidaNubeSheets" class="upload-progress-banner') &&
        stylesCss.includes('.upload-progress-banner.is-uploading') &&
        stylesCss.includes('background: #dc2626;') &&
        stylesCss.includes('color: #ffffff;'),
        true,
        "El banner de progreso al subir a Google Sheets es grande con fondo rojo (#dc2626) y letras blancas"
    );
    assertEqual(
        indexHtml.includes('id="modalDetalleDiaCalendario"') &&
        indexHtml.includes('id="tituloDetalleDiaCalendario"') &&
        indexHtml.includes('id="cuerpoDetalleDiaCalendario"') &&
        stylesCss.includes('.day-detail-shift-card.is-titular') &&
        stylesCss.includes('.day-detail-shift-card.is-companero'),
        true,
        "index.html y styles.css implementan el Modal de Detalle del Día en el calendario (tarjetas verde titular y gris compañero)"
    );
    assertEqual(
        Scripts.formatFechaTituloModalDia("2026-12-26") === "SABADO 26-12-2026" &&
        Scripts.formatTurnoModalDia("07-15") === "07Hs - 15Hs" &&
        Scripts.formatTurnoModalDia("15-23") === "15Hs - 23Hs" &&
        Scripts.formatTurnoModalDia("23-07") === "23Hs - 07Hs",
        true,
        "El Modal de Detalle del Día formatea fecha ('SABADO 26-12-2026') y turnos ('07Hs - 15Hs', '15Hs - 23Hs', '23Hs - 07Hs') exactamente como la muestra"
    );

    // 17. Orden cronológico en el Calendario (07-15 -> 15-23 -> 23-07) y apertura instantánea (< 50ms) del Modal del Día en Android APK
    const unsortedDayShifts = [
        { extendedProps: { empresa: "SIGLO21 (P3)", policia: "Arroyo P.", turno: "23-07" } },
        { extendedProps: { empresa: "SIGLO21 (P3)", policia: "Olivera F.", turno: "15-23" } },
        { extendedProps: { empresa: "SIGLO21 (P3)", policia: "Ortiz J.", turno: "07-15" } }
    ];
    const sortedDayShifts = [...unsortedDayShifts].sort(Scripts.compareCalendarEventsByShiftHour);
    assertEqual(
        sortedDayShifts.map(e => e.extendedProps.turno),
        ["07-15", "15-23", "23-07"],
        "El calendario ordena los policías cronológicamente de arriba hacia abajo: 1) 07-15, 2) 15-23, 3) 23-07"
    );
    assertEqual(
        scriptsJs.includes('eventOrder: compareCalendarEventsByShiftHour') &&
        scriptsJs.includes('eventOrderStrict: true') &&
        scriptsJs.includes('bindInstantCalendarDayTap(calendarEl)') &&
        !scriptsJs.includes('bodyTable.style.zoom = ratio') &&
        stylesCss.includes('touch-action: manipulation;'),
        true,
        "Android APK usa listener táctil directo (bindInstantCalendarDayTap + touch-action: manipulation) sin CSS zoom para abrir el modal al instante"
    );

    // 18. Navegación APK sin CDN externos bloqueantes (js/vendor local), lectura 100% local en solapas y sincronización en segundo plano
    const buildApkScriptCode = fs.readFileSync(path.resolve(__dirname, '../scripts/build-apk-assets.js'), 'utf8');
    const swJsCode = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf8');
    const storageJsCode = fs.readFileSync(path.resolve(__dirname, '../js/services/storage.js'), 'utf8');
    const notifJsCode = fs.readFileSync(path.resolve(__dirname, '../js/services/notifications.js'), 'utf8');
    const vendorFilesExpected = [
        'js/vendor/fullcalendar.min.js',
        'js/vendor/fullcalendar-es.min.js',
        'js/vendor/chart.umd.min.js',
        'js/vendor/html2canvas.min.js',
        'js/vendor/jspdf.umd.min.js',
        'js/vendor/jspdf.plugin.autotable.min.js'
    ];
    const hasAnyCdnUrl = /cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(
        indexHtml + precartonHtml + configHtml
    );
    assertEqual(hasAnyCdnUrl, false, "Los 3 HTML tienen 0 referencias CDN externas bloqueantes al cambiar de solapa");
    assertEqual(
        vendorFilesExpected.every(f =>
            fs.existsSync(path.resolve(__dirname, '..', f)) &&
            buildApkScriptCode.includes(f) &&
            swJsCode.includes(f)
        ),
        true,
        "Los 6 paquetes en js/vendor/ existen localmente y están registrados en build-apk-assets.js y sw.js"
    );
    const initStorageBody = storageJsCode.slice(
        storageJsCode.indexOf('function initStorage('),
        storageJsCode.indexOf('function savePolicias(')
    );
    assertEqual(
        !initStorageBody.includes('syncStateToLocalDB') &&
        scriptsJs.includes('cargarDesdeBaseLocal(false);') &&
        !scriptsJs.includes('cargarServiciosDesdeCloud().then(') &&
        scriptsJs.includes('_resumenDirty') &&
        scriptsJs.includes('_historialDirty') &&
        scriptsJs.includes('ensureChartsAndRenderResumen'),
        true,
        "initStorage y DOMContentLoaded leen 100% local sin reescrituras IndexedDB ni renderizado bloqueante de solapas ocultas"
    );
    assertEqual(
        precartonJsCode.includes('createDocumentFragment') &&
        precartonJsCode.includes("loadScriptOnce('js/vendor/jspdf.umd.min.js')") &&
        scriptsJs.includes("loadScriptOnce('js/vendor/html2canvas.min.js')") &&
        notifJsCode.includes("appStateChange") &&
        notifJsCode.includes("callbacks.flushOutbox") &&
        notifJsCode.includes("callbacks.fetchCloudPrecarton"),
        true,
        "Precartón usa DocumentFragment + jsPDF lazy; el motor de notificaciones ejecuta flushOutbox, fetchCloudPrecarton y appStateChange en segundo plano"
    );

    // 19. Desacople de Historial/Gráficos respecto a FullCalendar, lazy load de Agenda y batchRendering en APK
    assertEqual(
        !indexHtml.includes('<script src="js/vendor/fullcalendar.min.js"></script>') &&
        !indexHtml.includes('<script src="js/vendor/fullcalendar-es.min.js"></script>') &&
        scriptsJs.includes('async function ensureCalendarInitialized()'),
        true,
        "index.html difiere la carga síncrona de FullCalendar hasta abrir Agenda mediante ensureCalendarInitialized()"
    );
    const bodyFiltrar = scriptsJs.slice(
        scriptsJs.indexOf('function filtrarCalendario()'),
        scriptsJs.indexOf('function actualizarEstadoBaseDatosUI()')
    );
    const bodyTabla = scriptsJs.slice(
        scriptsJs.indexOf('function actualizarTabla()'),
        scriptsJs.indexOf('function aplicarPeriodoRapidoHistorial(')
    );
    const bodyKpis = scriptsJs.slice(
        scriptsJs.indexOf('function actualizarKPIsRapidosAgenda()'),
        scriptsJs.indexOf('async function ensureChartsAndRenderResumen()')
    );
    const bodyResumen = scriptsJs.slice(
        scriptsJs.indexOf('function calcularResumen()'),
        scriptsJs.indexOf('function filtrarCalendario()')
    );
    assertEqual(
        bodyFiltrar.includes('calendar.batchRendering') &&
        bodyFiltrar.includes("(ev.display || 'auto') !== nextDisplay") &&
        bodyTabla.includes('getLocalOwnEventos()') &&
        !bodyTabla.includes('if (!tbody || !calendar)') &&
        bodyKpis.includes('getLocalOwnEventos()') &&
        !bodyKpis.includes('if (!calendar) return') &&
        bodyResumen.includes('getLocalOwnEventos()') &&
        !bodyResumen.includes('if (!calendar) return'),
        true,
        "filtrarCalendario usa batchRendering con diff check; Historial, KPIs y Gráficos leen getLocalOwnEventos() sin esperar a FullCalendar"
    );
    assertEqual(
        Scripts.shouldEventBeVisibleInCalendar({ policia: "Olivera Fernando", empresa: "SIGLO21 (P3)" }, "", "") === true &&
        Scripts.shouldEventBeVisibleInCalendar({ policia: "Bracamonte Jonathan", empresa: "SIGLO21 (P3)", isPrecartonOtro: true }, "", "") === true &&
        Scripts.shouldEventBeVisibleInCalendar({ policia: "Olivera Fernando", empresa: "SIGLO21 (P3)" }, "Olivera Fernando", "") === true &&
        Scripts.shouldEventBeVisibleInCalendar({ policia: "Bracamonte Jonathan", empresa: "SIGLO21 (P3)", isPrecartonOtro: true }, "Olivera Fernando", "") === false &&
        Scripts.shouldEventBeVisibleInCalendar({ policia: "Olivera Fernando", empresa: "PALADINI" }, "Olivera Fernando", "SIGLO21 (P3)") === false &&
        !scriptsJs.includes('cPol.value = titular;') &&
        scriptsJs.includes('polFiltro && policia.toLowerCase() !== polFiltro.toLowerCase()'),
        true,
        "Agenda inicia con 'Policías: Todos' y al seleccionar al policía titular filtra estrictamente sus turnos en calendario y modal del día"
    );
    assertEqual(
        swJsCode.includes("CACHE_NAME = 'alfas-caminera-v53'") &&
        swJsCode.includes('{ ignoreSearch: true }'),
        true,
        "sw.js usa CACHE_NAME v53 y caches.match con ignoreSearch: true para index.html?tab=historial"
    );

    // 20. Modelo oficial de PDF de Precartón (banner negro, bloque crema subrayado, cabecera azul, columna Día/Fecha gris)
    assertEqual(
        Precarton.formatTurnoPdfHeader("07-15") === "07HS A 15HS" &&
        Precarton.formatTurnoPdfHeader("15-23") === "15HS A 23HS" &&
        Precarton.formatTurnoPdfHeader("23-07") === "23HS A 07HS" &&
        Precarton.formatTurnoPdfHeader("07:00hs a 15:00hs") === "07HS A 15HS" &&
        Precarton.formatTurnoPdfHeader("07:30-15:30") === "07:30HS A 15:30HS",
        true,
        "formatTurnoPdfHeader formatea los encabezados horarios del PDF en mayúsculas cortas (07HS A 15HS)"
    );
    const pdfMetaTest = Precarton.buildPrecartonPdfMetaSegments({
        nroServicio: "1137",
        domicilio: "AV. MONSEÑOR PABLO CABRERA KM 8.5",
        barrio: "LOS BOULEVARES",
        telefono: "0351-4757583",
        referente: "RODRIGUEZ GONZALO",
        telReferente: "0351-4757583",
        policiaEnc: "SUBOF. MY. ORELLANO ROBERTO",
        telPoliciaEnc: "3513557333",
        catSemana: "A",
        catFinde: "AP"
    }, "Diciembre", 2026);
    assertEqual(
        pdfMetaTest.line1.some(s => s.text === "Período:" && s.bold && s.underline) &&
        pdfMetaTest.line1.some(s => s.text === "Cat. Lun-Vie: A" && s.bold) &&
        pdfMetaTest.line2.some(s => s.text === "N° Serv:" && s.bold && s.underline) &&
        pdfMetaTest.line2.some(s => s.text === "Domicilio:" && s.bold && s.underline) &&
        pdfMetaTest.line3.some(s => s.text === "Referente:" && s.bold && s.underline) &&
        pdfMetaTest.line3.some(s => s.text === "Policía Encargado:" && s.bold && s.underline),
        true,
        "buildPrecartonPdfMetaSegments genera las 3 líneas de metadatos con etiquetas en negrita y subrayadas"
    );
    assertEqual(
        precartonJsCode.includes('function renderPrecartonPdfDocument(') &&
        precartonJsCode.includes('function drawStyledMetaLine(') &&
        precartonJsCode.includes('setFillColor(236, 226, 198)') &&
        precartonJsCode.includes('fillColor: [30, 96, 218]') &&
        precartonJsCode.includes('fillColor: [110, 114, 120]') &&
        precartonJsCode.includes('#ece2c6') &&
        precartonJsCode.includes('#1e60da') &&
        precartonJsCode.includes('#6e7278'),
        true,
        "exportarPrecartonPDF y abrirVisorPDFAutomatico replican el modelo oficial (negro/crema/azul/gris)"
    );

    // 21. Auditoría de Seguridad Pre-Lanzamiento (OWASP + Google Apps Script + APK)
    assertEqual(
        HelpersMod.isValidGoogleSheetsUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit") === true &&
        HelpersMod.isValidGoogleSheetsUrl("javascript:alert(1)//docs.google.com/spreadsheets") === false &&
        HelpersMod.isValidGoogleSheetsUrl("https://evil.example/docs.google.com/spreadsheets/d/1234567890") === false,
        true,
        "isValidGoogleSheetsUrl bloquea esquemas javascript:/dominios falsos y valida HTTPS docs.google.com/spreadsheets/d/..."
    );
    assertEqual(
        HelpersMod.isSafeImageDataUrl("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==") === true &&
        HelpersMod.isSafeImageDataUrl("data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+") === false &&
        HelpersMod.isSafeImageDataUrl("javascript:alert(1)") === false,
        true,
        "isSafeImageDataUrl acepta solo imágenes raster (PNG/JPG/WEBP/GIF) bloqueando SVG/XSS y javascript:"
    );
    const parsedProtoSafe = HelpersMod.safeJsonParseString('{"__proto__":{"polluted":true},"constructor":{"x":1},"ok":42}', null);
    assertEqual(
        Boolean(parsedProtoSafe && parsedProtoSafe.ok === 42 && ({}).polluted === undefined),
        true,
        "safeJsonParseString neutraliza claves __proto__/constructor/prototype evitando Prototype Pollution"
    );
    const jsonMalicioso = '{"policias":[{"nombre":"Test"}],"coloresPolicia":{"__proto__":"#000","Test":"url(evil)"},"empresas":{"__proto__":{"x":1},"EMPRESA_OK":{"turnos":["07-15"]}},"eventos":[]}';
    const restoreRes = Configuraciones.parseAndRestoreAlfasJson(jsonMalicioso);
    assertEqual(
        restoreRes.ok === true && ({}).polluted === undefined && ({}).x === undefined,
        true,
        "parseAndRestoreAlfasJson sanitiza colores, empresas y prototipos al restaurar alfas.json"
    );
    const savedSecAcc = CloudSync.saveLinkedGmailAccount({
        email: "sec.audit@gmail.com",
        oauthAccessToken: "ya29.SECRET_MUST_NOT_PERSIST",
        sheetUrl: "javascript:alert(1)//docs.google.com/spreadsheets"
    });
    assertEqual(
        Boolean(savedSecAcc && !savedSecAcc.oauthAccessToken && savedSecAcc.sheetUrl === ""),
        true,
        "CloudSync.saveLinkedGmailAccount nunca persiste oauthAccessToken ni URLs inseguras en localStorage"
    );
    assertEqual(
        gasCodeUpdated.includes('function escapeHtmlGas(') &&
        gasCodeUpdated.includes('function sanitizeCellForSheets(') &&
        gasCodeUpdated.includes('function isValidEmailGas(') &&
        gasCodeUpdated.includes('function buildSafeSheetName(') &&
        gasCodeUpdated.includes('function verifyOptionalApiToken(') &&
        !gasCodeUpdated.includes('SpreadsheetApp.getActiveSpreadsheet()'),
        true,
        "GoogleAppsScript_AutoSheet.gs endurecido: escape HTML, sanitización de fórmulas, validación de correo/token y sin fallback a ActiveSpreadsheet"
    );
    assertEqual(
        !precartonJsCode.includes("onclick=\"seleccionarEmpresaRapido('") &&
        !precartonJsCode.includes("onclick=\"abrirVisorImagenPrecartonCompleta('") &&
        !precartonJsCode.includes("onclick=\"eliminarFotoPrecartonGuardada('"),
        true,
        "precarton.js elimina handlers onclick dinámicos propensos a XSS usando data-attributes y addEventListener"
    );
    const workflowYmlSec = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/build-android-apk.yml'), 'utf8');
    const manifestTplSec = fs.readFileSync(path.resolve(__dirname, '../android-res/AndroidManifest.xml'), 'utf8');
    assertEqual(
        indexHtml.includes('http-equiv="Content-Security-Policy"') &&
        configHtml.includes('http-equiv="Content-Security-Policy"') &&
        precartonHtml.includes('http-equiv="Content-Security-Policy"') &&
        !indexHtml.includes("'unsafe-eval'") &&
        !configHtml.includes("'unsafe-eval'") &&
        !precartonHtml.includes("'unsafe-eval'") &&
        workflowYmlSec.includes('allowBackup="false"') &&
        workflowYmlSec.includes('usesCleartextTraffic="false"') &&
        manifestTplSec.includes('android:allowBackup="false"') &&
        manifestTplSec.includes('android:usesCleartextTraffic="false"'),
        true,
        "Los 3 HTML incluyen CSP estricto (sin unsafe-eval) y el build APK fuerza allowBackup=false y usesCleartextTraffic=false"
    );

    console.log(`\n=== RESUMEN FINAL QA V16: ${passed} PASARON | ${failed} FALLARON ===`);
    return failed === 0;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { runTestSuite };
}

if (typeof require !== 'undefined' && typeof window === 'undefined') {
    runTestSuite().then(success => {
        if (!success) process.exit(1);
    });
}
