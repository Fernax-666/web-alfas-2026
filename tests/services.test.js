/**
 * @file services.test.js
 * @description Suite de Pruebas Unitarias e Integración V15 para Gestión de Servicios Adicionales (Web Alfas 2026).
 * Verifica:
 *  1. Actualización de Montos (Tarifas): Recalcula únicamente el mes en curso y meses siguientes cargados (para actualizar Gráficos y KPIs) SIN sobrescribir nunca meses anteriores.
 *  2. Botón Unificado en 3. Base de Datos Local, Nube Gmail y Alertas (`vincularRastrearYChequearServidorUnificado`) y eliminación del botón `Crear y Subir Archivo .xlsx`.
 *  3. Regla de Alarma de Notificaciones (1 minuto antes del ingreso y 1 minuto antes del cierre del servicio adicional con mensaje y sonido):
 *     - Ingreso: "recuerda de agendarte por la aplicacion de adicionales (foto)"
 *     - Cierre: "recuerda de cerrar la aplicación de adicionales (foto)"
 *     - Horarios: 07:00 a 15:00, 15:00 a 23:00, 23:00 a 07:00, 06:00 a 14:00, 14:00 a 22:00, y 22:00 a 06:00 dividido en dos tramos (22:00 a 23:59 y 00:00 a 06:00).
 *  4. Etiquetas de estado (`.system-status-bar`) en 1 sola línea (máximo 2 líneas, hasta 4 etiquetas por línea) en Agenda, Gráficos, Historial y Configuraciones.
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

    console.log("=== INICIANDO SUITE DE PRUEBAS INTEGRAL V15 (TARIFAS MES EN CURSO/SIGUIENTE, ALARMAS 1 MIN ANTES, BOTÓN UNIFICADO Y ETIQUETAS) ===");

    // 1. Seguridad base
    assertEqual(escapeHTML('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;', "Sanitización XSS básica");
    assertEqual(sanitizeForSpreadsheet('=CMD("calc")'), "'=CMD(\"calc\")", "Bloqueo de fórmula =CMD()");

    // 2. Verificación de Bundle Web Capacitor (www/)
    buildWebDir();
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    const configHtml = fs.readFileSync(path.resolve(__dirname, '../Configuraciones.html'), 'utf8');
    const stylesCss = fs.readFileSync(path.resolve(__dirname, '../css/styles.css'), 'utf8');

    // 3. Regla de Actualización de Montos: Solo Mes en Curso y Mes Siguiente, sin sobrescribir meses anteriores
    const mockEvents = [
        {
            start: "2026-10-15",
            extendedProps: { policia: "Olivera Fernando", empresa: "PALADINI", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        },
        {
            start: "2026-11-10",
            extendedProps: { policia: "Olivera Fernando", empresa: "PALADINI", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        },
        {
            start: "2026-12-05",
            extendedProps: { policia: "Olivera Fernando", empresa: "PALADINI", turno: "07-15", cat: "A", h: 8, vh: 10000, cost: 80000 }
        }
    ];
    Storage.saveEventos(mockEvents);
    const recalcRes = Configuraciones.recalcularEventosGuardados("2026-11", mockEvents);
    assertEqual(recalcRes.currentYM, "2026-11", "recalcularEventosGuardados identifica el mes en curso 2026-11");
    assertEqual(recalcRes.preservedPastCount, 1, "recalcularEventosGuardados protege los turnos de meses anteriores (2026-10) sin sobrescribirlos");
    assertEqual(recalcRes.updatedCount, 2, "recalcularEventosGuardados actualiza los turnos del mes en curso (2026-11) y del mes siguiente cargado (2026-12)");
    assertEqual(recalcRes.updatedMonths, ["2026-11", "2026-12"], "Los meses recalculados son únicamente el mes en curso y el mes siguiente");
    assertEqual(mockEvents[0].extendedProps.cost, 80000, "El costo histórico del mes anterior (2026-10) permanece intacto en $80.000");
    assertEqual(mockEvents[1].extendedProps.cost !== 80000 && mockEvents[2].extendedProps.cost !== 80000, true, "Los costos del mes en curso (2026-11) y mes siguiente (2026-12) se actualizaron con la nueva tarifa");

    // 4. Sección 3: Un solo botón unificado y eliminación del botón Crear y Subir Archivo .xlsx
    assertEqual(
        configHtml.includes('id="btnUnificadoGmailCloud"') &&
        configHtml.includes('vincularRastrearYChequearServidorUnificado()'),
        true,
        "Configuraciones.html utiliza un único botón unificado para Vinculación, Rastrear/Verificar y Chequear Servidor"
    );
    assertEqual(
        configHtml.includes('id="btnExportarArchivoSheetDrive"') ||
        configHtml.includes('exportarYGuardarArchivoGoogleSheets4Solapas()'),
        false,
        "Configuraciones.html eliminó el botón Crear y Subir Archivo .xlsx"
    );

    // 5. Regla de Alarmas 1 Minuto Antes de Ingreso y Fin de Servicio Adicional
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

    // 6. Etiquetas de estado en 1 sola línea (máx. 2 líneas, hasta 4 etiquetas por línea)
    assertEqual(
        stylesCss.includes('.system-status-bar .badge') &&
        stylesCss.includes('max-width: calc(25% - 4px)'),
        true,
        "CSS de .system-status-bar organiza hasta 4 etiquetas por línea en 1-2 líneas compactas"
    );

    // 7. Solapa Historial (5 columnas sin Acción), Filtros de Grupos Horarios, Configuraciones contraídas, sin menciones a Botón 3/4/6 y orden Gestión de Empresas
    const configJs = fs.readFileSync(path.resolve(__dirname, '../js/configuraciones.js'), 'utf8');
    const cloudSyncJs = fs.readFileSync(path.resolve(__dirname, '../js/services/cloudSync.js'), 'utf8');
    const hasObsoleteButtonRefs = /Botón\s+[346]\b/.test(configHtml) || /Botón\s+[346]\b/.test(configJs) || /Botón\s+[346]\b/.test(cloudSyncJs);
    assertEqual(hasObsoleteButtonRefs, false, "Los textos de rastreo y ayuda no mencionan botones eliminados (Botón 3, Botón 4 ni Botón 6)");
    assertEqual(
        configHtml.indexOf('id="listaEmpresas"') > -1 &&
        configHtml.indexOf('id="nuevoEmpresa"') > -1 &&
        configHtml.indexOf('id="listaEmpresas"') < configHtml.indexOf('id="nuevoEmpresa"'),
        true,
        "En 5. Gestión de Empresas se muestran primero las Empresas Registradas y luego el formulario"
    );
    assertEqual(indexHtml.includes('<th>Acción</th>'), false, "Solapa Historial mantiene únicamente las 5 columnas sin columna Acción");
    assertEqual(indexHtml.includes('id="filtroMesHorariosDashboard"') && indexHtml.includes('id="filtroEmpresaHorariosDashboard"'), true, "Gráfico 1 de Grupos Horarios incluye filtros de Mes y Empresa");
    assertEqual(configHtml.includes('accordion-card active'), false, "Todas las secciones numeradas de Configuraciones inician contraídas por defecto");

    console.log(`\n=== RESUMEN FINAL QA V15: ${passed} PASARON | ${failed} FALLARON ===`);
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
