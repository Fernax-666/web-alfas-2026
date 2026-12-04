/**
 * @file notifications.js
 * @description Motor Inteligente de Notificaciones y Sincronización Programada (window.AlfaNotifications):
 *  1. Solicita permiso para enviar notificaciones cuando la aplicación ha sido instalada / iniciada
 *     (usando `@capacitor/local-notifications` en Android APK y `Notification.requestPermission()` en Windows PC).
 *  2. Lee la base de datos 3 veces al día (ventanas de las 08:00, 14:00 y 20:00 hs + al abrir/reanudar la app)
 *     para detectar cambios nuevos desde Google Sheets / SQLite local y notificar al usuario.
 *  3. Calcula automáticamente todos los servicios próximos y, 1 DÍA ANTES del servicio designado,
 *     programa y envía 2 ALERTAS AL DÍA (09:00 hs y 20:00 hs del día previo) avisando que hay un servicio
 *     vigente próximo a cumplimentar.
 *  4. Al tocar la notificación o la alerta activa, posiciona y sincroniza el Calendario exactamente en la fecha del servicio.
 * Compatible con entornos de Navegador (window.AlfaNotifications) y Node.js (CommonJS).
 */

(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = factory();
    } else {
        root.AlfaNotifications = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const NOTIF_META_KEY = "alfa_notifications_meta_v18";
    const DAILY_SYNC_HOURS = [8, 14, 20]; // 3 lecturas diarias de la base de datos: 08:00, 14:00 y 20:00 hs
    const DAY_BEFORE_ALERT_HOURS = [9, 20]; // 2 alertas diarias el día anterior al servicio: 09:00 y 20:00 hs

    // Mensajes oficiales de alarma para ingreso y cierre de servicio adicional (1 minuto antes)
    const MSG_ALARMA_INGRESO_SVC = "recuerda de agendarte por la aplicacion de adicionales (foto)";
    const MSG_ALARMA_CIERRE_SVC = "recuerda de cerrar la aplicación de adicionales (foto)";

    let _checkIntervalId = null;
    let _alarmMinuteIntervalId = null;

    /**
     * Emite una señal acústica tipo alarma (3 bips dobles) mediante Web Audio API
     * para alertar al efectivo 1 minuto antes de ingresar o finalizar un servicio adicional.
     * @returns {boolean} true si se reprodujo o encoló el tono acústico
     */
    function playAlarmSound() {
        try {
            if (typeof window === 'undefined') return false;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return false;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            const freqs = [880, 1046.5, 880, 1046.5, 880, 1174.66];
            freqs.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now + idx * 0.18);
                gain.gain.setValueAtTime(0.001, now + idx * 0.18);
                gain.gain.exponentialRampToValueAtTime(0.32, now + idx * 0.18 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.15);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + idx * 0.18);
                osc.stop(now + idx * 0.18 + 0.16);
            });
            return true;
        } catch (_) {
            return false;
        }
    }

    /**
     * Parsea el horario de un servicio adicional agendado y devuelve las ventanas de alarma
     * exactamente 1 minuto antes del ingreso y 1 minuto antes del cierre del servicio.
     *
     * Horarios contemplados:
     * - 07:00hs a 15:00hs (07-15) -> Ingreso 06:59, Cierre 14:59
     * - 15:00hs a 23:00hs (15-23) -> Ingreso 14:59, Cierre 22:59
     * - 23:00hs a 07:00hs (23-07) -> Ingreso 22:59 (día servicio), Cierre 06:59 (día siguiente)
     * - 06:00hs a 14:00hs (06-14) -> Ingreso 05:59, Cierre 13:59
     * - 14:00hs a 22:00hs (14-22) -> Ingreso 13:59, Cierre 21:59
     * - 22:00hs a 06:00hs (22-06) -> REGLA ESPECIAL DIVIDIDA EN DOS TRAMOS:
     *     Tramo 1 (22:00hs a 23:59hs): Ingreso 21:59 (1 min antes de 22:00) y Cierre 23:58 (1 min antes de 23:59)
     *     Tramo 2 (00:00hs a 06:00hs): Ingreso 23:59 (1 min antes de 00:00) y Cierre 05:59 del día siguiente (1 min antes de 06:00)
     *
     * @param {string} fechaStr - Fecha del servicio YYYY-MM-DD
     * @param {string} turnoStr - Turno del servicio (ej: "07-15", "07:00hs a 15:00hs", "22-06", "22:00hs a 06:00hs")
     * @returns {Array<{
     *   segmentIndex: number,
     *   segmentLabel: string,
     *   startAt: Date,
     *   endAt: Date,
     *   ingresoAlarmAt: Date,
     *   cierreAlarmAt: Date,
     *   ingresoHHMM: string,
     *   cierreHHMM: string,
     *   ingresoMessage: string,
     *   cierreMessage: string
     * }>}
     */
    function parseShiftAlarmWindows(fechaStr, turnoStr) {
        const cleanFecha = String(fechaStr || "").split("T")[0].trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanFecha)) return [];
        const [y, m, d] = cleanFecha.split("-").map(Number);

        const raw = String(turnoStr || "").trim().toLowerCase();
        // Extraer horas y minutos de inicio y fin: soporta "07-15", "07:00hs a 15:00hs", "07:30-15:30", "de 06:00hs a 14:00hs"
        const match = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(?:hs|h)?\s*(?:-|a|hasta)\s*(\d{1,2})(?::(\d{2}))?/i);
        if (!match) return [];

        const startH = parseInt(match[1], 10);
        const startM = match[2] ? parseInt(match[2], 10) : 0;
        const endH = parseInt(match[3], 10);
        const endM = match[4] ? parseInt(match[4], 10) : 0;

        if (startH < 0 || startH > 23 || endH < 0 || endH > 23) return [];

        const pad2 = (n) => String(n).padStart(2, '0');
        const formatHHMM = (dt) => `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;

        // REGLA ESPECIAL: 22:00hs a 06:00hs se divide en dos tramos:
        // 1) 22:00hs a 23:59hs
        // 2) 00:00hs a 06:00hs
        if (startH === 22 && startM === 0 && endH === 6 && endM === 0) {
            const seg1Start = new Date(y, m - 1, d, 22, 0, 0, 0);
            const seg1End = new Date(y, m - 1, d, 23, 59, 0, 0);
            const seg1IngresoAlarm = new Date(seg1Start.getTime() - 60 * 1000); // 21:59
            const seg1CierreAlarm = new Date(seg1End.getTime() - 60 * 1000);    // 23:58

            const seg2Start = new Date(y, m - 1, d + 1, 0, 0, 0, 0);
            const seg2End = new Date(y, m - 1, d + 1, 6, 0, 0, 0);
            const seg2IngresoAlarm = new Date(seg2Start.getTime() - 60 * 1000); // 23:59 del día de inicio (1 min antes de 00:00)
            const seg2CierreAlarm = new Date(seg2End.getTime() - 60 * 1000);    // 05:59 del día siguiente (1 min antes de 06:00)

            return [
                {
                    segmentIndex: 1,
                    segmentLabel: "22:00hs a 23:59hs (Tramo 1/2)",
                    startAt: seg1Start,
                    endAt: seg1End,
                    ingresoAlarmAt: seg1IngresoAlarm,
                    cierreAlarmAt: seg1CierreAlarm,
                    ingresoHHMM: formatHHMM(seg1IngresoAlarm),
                    cierreHHMM: formatHHMM(seg1CierreAlarm),
                    ingresoMessage: MSG_ALARMA_INGRESO_SVC,
                    cierreMessage: MSG_ALARMA_CIERRE_SVC
                },
                {
                    segmentIndex: 2,
                    segmentLabel: "00:00hs a 06:00hs (Tramo 2/2)",
                    startAt: seg2Start,
                    endAt: seg2End,
                    ingresoAlarmAt: seg2IngresoAlarm,
                    cierreAlarmAt: seg2CierreAlarm,
                    ingresoHHMM: formatHHMM(seg2IngresoAlarm),
                    cierreHHMM: formatHHMM(seg2CierreAlarm),
                    ingresoMessage: MSG_ALARMA_INGRESO_SVC,
                    cierreMessage: MSG_ALARMA_CIERRE_SVC
                }
            ];
        }

        const startAt = new Date(y, m - 1, d, startH, startM, 0, 0);
        const crossesMidnight = (endH < startH) || (endH === startH && endM <= startM);
        const endAt = crossesMidnight
            ? new Date(y, m - 1, d + 1, endH, endM, 0, 0)
            : new Date(y, m - 1, d, endH, endM, 0, 0);

        const ingresoAlarmAt = new Date(startAt.getTime() - 60 * 1000);
        const cierreAlarmAt = new Date(endAt.getTime() - 60 * 1000);

        return [
            {
                segmentIndex: 1,
                segmentLabel: `${pad2(startH)}:${pad2(startM)}hs a ${pad2(endH)}:${pad2(endM)}hs`,
                startAt,
                endAt,
                ingresoAlarmAt,
                cierreAlarmAt,
                ingresoHHMM: formatHHMM(ingresoAlarmAt),
                cierreHHMM: formatHHMM(cierreAlarmAt),
                ingresoMessage: MSG_ALARMA_INGRESO_SVC,
                cierreMessage: MSG_ALARMA_CIERRE_SVC
            }
        ];
    }

    /**
     * Calcula todas las alarmas de ingreso y egreso (1 minuto antes) para los servicios agendados
     * cercanos a la fecha de referencia (ayer, hoy y mañana para cubrir cruces de medianoche).
     * @param {Array} eventsList
     * @param {Date} [referenceDate=new Date()]
     * @param {string} [policiaFiltro=""]
     * @returns {Array<{
     *   alarmId: string,
     *   type: 'ingreso'|'cierre',
     *   triggerAt: Date,
     *   triggerHHMM: string,
     *   fechaServicio: string,
     *   empresa: string,
     *   policia: string,
     *   turno: string,
     *   segmentLabel: string,
     *   title: string,
     *   message: string
     * }>}
     */
    function computeShiftEntryExitAlarms(eventsList, referenceDate = new Date(), policiaFiltro = "") {
        const refDayStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() - 1, 0, 0, 0);
        const refDayEnd = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() + 2, 23, 59, 59);
        const cleanFilter = String(policiaFiltro || "").trim().toLowerCase();

        const alarms = [];
        (Array.isArray(eventsList) ? eventsList : []).forEach((ev) => {
            const props = ev.extendedProps || ev;
            const fechaStr = String(ev.start || props.fecha || "").split("T")[0];
            if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) return;

            const [y, m, d] = fechaStr.split("-").map(Number);
            const evDate = new Date(y, m - 1, d, 12, 0, 0);
            if (evDate < refDayStart || evDate > refDayEnd) return;

            const policia = String(props.policia || "").trim();
            if (cleanFilter && policia.toLowerCase() !== cleanFilter) return;

            const empresa = String(props.empresa || "Servicio Adicional").trim();
            const turno = String(props.turno || "").trim();
            const windows = parseShiftAlarmWindows(fechaStr, turno);

            windows.forEach(w => {
                alarms.push({
                    alarmId: `${fechaStr}_${empresa}_${policia}_${turno}_seg${w.segmentIndex}_ingreso`,
                    type: 'ingreso',
                    triggerAt: w.ingresoAlarmAt,
                    triggerHHMM: w.ingresoHHMM,
                    fechaServicio: fechaStr,
                    empresa,
                    policia,
                    turno,
                    segmentLabel: w.segmentLabel,
                    title: `⏰ Alarma Ingreso Svc (${empresa})`,
                    message: MSG_ALARMA_INGRESO_SVC
                });
                alarms.push({
                    alarmId: `${fechaStr}_${empresa}_${policia}_${turno}_seg${w.segmentIndex}_cierre`,
                    type: 'cierre',
                    triggerAt: w.cierreAlarmAt,
                    triggerHHMM: w.cierreHHMM,
                    fechaServicio: fechaStr,
                    empresa,
                    policia,
                    turno,
                    segmentLabel: w.segmentLabel,
                    title: `⏰ Alarma Fin Svc (${empresa})`,
                    message: MSG_ALARMA_CIERRE_SVC
                });
            });
        });

        return alarms;
    }

    function getUtilsRef() {
        if (typeof window !== 'undefined' && window.AlfaUtils) return window.AlfaUtils;
        try {
            if (typeof require === 'function') return require('../utils/helpers.js');
        } catch (_) {}
        return {
            getLocalYMD: (d) => d.toISOString().slice(0, 10),
            formatearTurno: (t) => t || ""
        };
    }

    function getNativeLocalNotificationsPlugin() {
        if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins) {
            return window.Capacitor.Plugins.LocalNotifications || null;
        }
        return null;
    }

    function loadNotifMeta() {
        if (typeof localStorage === 'undefined') {
            return { permissionGranted: false, lastDbSyncSlot: "", firedAlertKeys: {}, knownEventsHash: "" };
        }
        try {
            const raw = localStorage.getItem(NOTIF_META_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return {
                permissionGranted: Boolean(parsed.permissionGranted),
                lastDbSyncSlot: parsed.lastDbSyncSlot || "",
                firedAlertKeys: parsed.firedAlertKeys || {},
                knownEventsHash: parsed.knownEventsHash || "",
                lastSyncTimestamp: parsed.lastSyncTimestamp || ""
            };
        } catch (_) {
            return { permissionGranted: false, lastDbSyncSlot: "", firedAlertKeys: {}, knownEventsHash: "" };
        }
    }

    function saveNotifMeta(metaObj) {
        if (typeof localStorage === 'undefined') return;
        try {
            localStorage.setItem(NOTIF_META_KEY, JSON.stringify(metaObj));
        } catch (_) {}
    }

    /**
     * Solicita permiso de notificaciones al usuario en Android APK (@capacitor/local-notifications)
     * o en Windows PC / Navegador (Web Notifications API).
     * @returns {Promise<{granted: boolean, platform: string}>}
     */
    async function requestNotificationPermissions() {
        const nativePlugin = getNativeLocalNotificationsPlugin();

        // 1. Android APK Nativo
        if (nativePlugin && typeof nativePlugin.requestPermissions === 'function') {
            try {
                const permStatus = await nativePlugin.requestPermissions();
                const granted = permStatus && permStatus.display === 'granted';
                const meta = loadNotifMeta();
                meta.permissionGranted = granted;
                saveNotifMeta(meta);
                return { granted, platform: 'android-apk' };
            } catch (err) {
                console.warn("[AlfaNotifications] Error solicitando permiso nativo en APK:", err);
            }
        }

        // 2. Navegador PC / PWA
        if (typeof window !== 'undefined' && 'Notification' in window) {
            try {
                if (Notification.permission === 'granted') {
                    const meta = loadNotifMeta();
                    meta.permissionGranted = true;
                    saveNotifMeta(meta);
                    return { granted: true, platform: 'web-pc' };
                }
                if (Notification.permission !== 'denied') {
                    const res = await Notification.requestPermission();
                    const granted = res === 'granted';
                    const meta = loadNotifMeta();
                    meta.permissionGranted = granted;
                    saveNotifMeta(meta);
                    return { granted, platform: 'web-pc' };
                }
            } catch (_) {}
        }

        return { granted: false, platform: 'unsupported' };
    }

    /**
     * Calcula todos los servicios cuyo turno se cumple MAÑANA (1 día después de `referenceDate`),
     * y genera las 2 alertas programadas del día anterior (09:00 hs y 20:00 hs).
     * @param {Array} eventsList - Lista de eventos de servicios guardados.
     * @param {Date} [referenceDate=new Date()] - Fecha/hora de referencia actual.
     * @param {string} [policiaFiltro=""] - Si se especificó un policía titular del dispositivo, filtra o prioriza sus servicios.
     * @returns {{
     *   tomorrowYMD: string,
     *   tomorrowServices: Array<{fecha: string, empresa: string, policia: string, turno: string, categoria: string}>,
     *   scheduledAlerts: Array<{id: number, alertKey: string, fireAt: Date, slotHour: number, serviceDate: string, title: string, body: string}>
     * }}
     */
    function computeUpcomingServiceAlerts(eventsList, referenceDate = new Date(), policiaFiltro = "") {
        const utils = getUtilsRef();
        const ref = (referenceDate instanceof Date && !isNaN(referenceDate.getTime())) ? referenceDate : new Date();

        const tomorrow = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1, 0, 0, 0);
        const tomorrowYMD = utils.getLocalYMD(tomorrow);
        const todayYMD = utils.getLocalYMD(ref);

        const safeEvents = Array.isArray(eventsList) ? eventsList : [];
        const tomorrowServices = [];
        const scheduledAlerts = [];

        // Recorrer eventos futuros (desde mañana hasta los próximos 30 días para dejar alarmas programadas en Android OS)
        safeEvents.forEach((ev, idx) => {
            const p = ev.extendedProps || ev;
            const fechaStr = String(ev.start || p.fecha || "").split("T")[0];
            if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) return;

            const policia = String(p.policia || "").trim();
            const empresa = String(p.empresa || "").trim();
            const turno = String(p.turno || "").trim();
            const categoria = String(p.cat || p.categoria || "A").trim();

            if (!policia || !empresa) return;
            if (policiaFiltro && policia.toLowerCase() !== policiaFiltro.trim().toLowerCase()) return;

            if (fechaStr === tomorrowYMD) {
                tomorrowServices.push({ fecha: fechaStr, empresa, policia, turno, categoria });
            }

            // Calcular el día anterior al servicio (fechaStr - 1 día)
            const [y, m, d] = fechaStr.split("-").map(Number);
            const serviceDateObj = new Date(y, m - 1, d, 0, 0, 0);
            const dayBeforeObj = new Date(y, m - 1, d - 1, 0, 0, 0);
            const dayBeforeYMD = utils.getLocalYMD(dayBeforeObj);

            // Solo programar si el servicio es mañana o en los próximos 15 días
            const diffDays = Math.round((serviceDateObj - new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())) / (1000 * 60 * 60 * 24));
            if (diffDays >= 1 && diffDays <= 15) {
                const turnoFormateado = utils.formatearTurno ? utils.formatearTurno(turno) : turno;

                DAY_BEFORE_ALERT_HOURS.forEach((hourSlot, slotIdx) => {
                    const fireAt = new Date(dayBeforeObj.getFullYear(), dayBeforeObj.getMonth(), dayBeforeObj.getDate(), hourSlot, 0, 0);
                    const alertKey = `alert_${fechaStr}_${empresa}_${policia}_${turno}_${hourSlot}h`;
                    const numericId = 10000 + (idx * 10) + slotIdx;
                    const etiquetaMomento = hourSlot < 12 ? "Alerta Matutina (24h antes)" : "Recordatorio Vespertino (Mañana)";

                    scheduledAlerts.push({
                        id: numericId,
                        alertKey,
                        fireAt,
                        dayBeforeYMD,
                        slotHour: hourSlot,
                        serviceDate: fechaStr,
                        empresa,
                        policia,
                        turno: turnoFormateado,
                        title: `🚨 Servicio Vigente Mañana (${fechaStr})`,
                        body: `${etiquetaMomento}: ${policia} en ${empresa} — Turno ${turnoFormateado}. Toque para ver en el Calendario.`
                    });
                });
            }
        });

        return {
            todayYMD,
            tomorrowYMD,
            tomorrowServices,
            scheduledAlerts
        };
    }

    /**
     * Dispara una notificación inmediata en el dispositivo (Android APK o Windows PC)
     * y opcionalmente posiciona el calendario al hacer clic.
     * @param {{title: string, body: string, targetDate?: string}} notifData 
     */
    async function dispatchImmediateNotification({ title, body, targetDate }) {
        const nativePlugin = getNativeLocalNotificationsPlugin();

        // 1. Android APK Nativo
        if (nativePlugin && typeof nativePlugin.schedule === 'function') {
            try {
                await nativePlugin.schedule({
                    notifications: [{
                        id: Math.floor(Date.now() % 2147483000),
                        title: String(title || "Web Alfas 2026"),
                        body: String(body || ""),
                        schedule: { at: new Date(Date.now() + 1000) },
                        extra: { targetDate: targetDate || "" }
                    }]
                });
                return true;
            } catch (_) {}
        }

        // 2. Navegador PC / Web Notification API
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
                const n = new Notification(String(title || "Web Alfas 2026"), {
                    body: String(body || ""),
                    icon: "img/portada_2.jpg",
                    tag: targetDate ? `alfa_srv_${targetDate}` : undefined
                });
                n.onclick = function () {
                    window.focus();
                    if (targetDate && typeof window.posicionarCalendarioEnServicio === 'function') {
                        window.posicionarCalendarioEnServicio(targetDate);
                    }
                };
                return true;
            } catch (_) {}
        }

        return false;
    }

    /**
     * Sincroniza y programa en el sistema operativo Android (vía `@capacitor/local-notifications`)
     * todas las alertas de 1 día antes (2 veces al día: 09:00 y 20:00 hs) y evalúa si corresponde
     * disparar la alerta de hoy para los servicios de mañana.
     * @param {Array} eventsList - Eventos actuales del calendario / base de datos local.
     * @param {Object} [options]
     * @param {string} [options.policiaTitular] - Filtro opcional por policía titular.
     * @param {Function} [options.onAlertBanner] - Callback para mostrar banner visual en la app y posicionar calendario.
     * @returns {Promise<{scheduledCount: number, tomorrowCount: number, tomorrowYMD: string}>}
     */
    async function scheduleServiceReminders(eventsList, options = {}) {
        const now = (options.referenceDate instanceof Date && !isNaN(options.referenceDate.getTime()))
            ? options.referenceDate
            : new Date();
        const plan = computeUpcomingServiceAlerts(eventsList, now, options.policiaTitular || "");
        const shiftAlarms = computeShiftEntryExitAlarms(eventsList, now, options.policiaTitular || "");
        const nativePlugin = getNativeLocalNotificationsPlugin();
        const meta = loadNotifMeta();

        // 1. Programar alarmas exactas futuras en Android APK (@capacitor/local-notifications)
        // Incluye tanto las alertas 24h antes como las alarmas de 1 minuto antes de ingresar y finalizar el servicio adicional
        if (nativePlugin && typeof nativePlugin.schedule === 'function') {
            try {
                const futureDayBefore = plan.scheduledAlerts
                    .filter(a => a.fireAt.getTime() > now.getTime() + 5000)
                    .slice(0, 40)
                    .map(a => ({
                        id: a.id,
                        title: a.title,
                        body: a.body,
                        schedule: { at: a.fireAt, allowWhileIdle: true },
                        extra: { targetDate: a.serviceDate, empresa: a.empresa, policia: a.policia }
                    }));

                const futureShiftAlarms = shiftAlarms
                    .filter(a => a.triggerAt.getTime() > now.getTime() + 2000)
                    .slice(0, 40)
                    .map((a, idx) => ({
                        id: 50000 + idx,
                        title: a.title,
                        body: a.message,
                        schedule: { at: a.triggerAt, allowWhileIdle: true },
                        extra: { targetDate: a.fechaServicio, empresa: a.empresa, policia: a.policia, alarmType: a.type }
                    }));

                const allFuture = [...futureDayBefore, ...futureShiftAlarms];
                if (allFuture.length > 0) {
                    await nativePlugin.schedule({ notifications: allFuture });
                }
            } catch (err) {
                console.warn("[AlfaNotifications] Aviso programando alarmas futuras en Android:", err);
            }
        }

        // 2. Evaluar si en el minuto actual corresponde disparar una alarma de Ingreso o Cierre de servicio adicional (1 min antes)
        await evaluateActiveShiftMinuteAlarms(eventsList, {
            referenceDate: now,
            policiaTitular: options.policiaTitular || "",
            onAlertBanner: options.onAlertBanner
        });

        // 3. Verificar si HOY (1 día antes del servicio de MAÑANA) debemos disparar alguna de las 2 alertas diarias (09:00 o 20:00 hs)
        if (plan.tomorrowServices.length > 0) {
            const currentHour = now.getHours();
            // Determinar cuál de las 2 ventanas diarias de alerta (09:00 o 20:00) está activa
            const activeAlertSlot = currentHour >= 18 ? "20h" : (currentHour >= 7 ? "09h" : "init");
            const batchAlertKey = `daybefore_${plan.tomorrowYMD}_${activeAlertSlot}`;

            if (!meta.firedAlertKeys[batchAlertKey]) {
                meta.firedAlertKeys[batchAlertKey] = new Date().toISOString();
                saveNotifMeta(meta);

                const firstSrv = plan.tomorrowServices[0];
                const resumenTurnos = plan.tomorrowServices
                    .map(s => `${s.policia} en ${s.empresa} (${s.turno})`)
                    .join(" | ");

                const alertTitle = `🚨 Servicio Vigente Mañana (${plan.tomorrowYMD})`;
                const alertBody = plan.tomorrowServices.length === 1
                    ? `Mañana tiene servicio asignado: ${firstSrv.policia} en ${firstSrv.empresa} (${firstSrv.turno}).`
                    : `Mañana hay ${plan.tomorrowServices.length} servicios vigentes: ${resumenTurnos}`;

                await dispatchImmediateNotification({
                    title: alertTitle,
                    body: alertBody,
                    targetDate: plan.tomorrowYMD
                });

                if (typeof options.onAlertBanner === 'function') {
                    options.onAlertBanner({
                        tomorrowYMD: plan.tomorrowYMD,
                        services: plan.tomorrowServices,
                        title: alertTitle,
                        body: alertBody
                    });
                }
            } else if (typeof options.onAlertBanner === 'function') {
                // Aunque la notificación sonora ya haya sonado en esta ventana, mantener el banner visual interactivo en la UI
                options.onAlertBanner({
                    tomorrowYMD: plan.tomorrowYMD,
                    services: plan.tomorrowServices,
                    title: `🚨 Servicio Vigente Mañana (${plan.tomorrowYMD})`,
                    body: `Hay ${plan.tomorrowServices.length} servicio(s) programado(s) para mañana.`
                });
            }
        }

        return {
            scheduledCount: plan.scheduledAlerts.length + shiftAlarms.length,
            shiftAlarmsCount: shiftAlarms.length,
            tomorrowCount: plan.tomorrowServices.length,
            tomorrowYMD: plan.tomorrowYMD
        };
    }

    /**
     * Evalúa en tiempo real si la hora actual coincide con el minuto exacto (1 minuto antes del inicio o 1 minuto antes del fin)
     * de un servicio adicional agendado, reproduciendo sonido de alarma y enviando el mensaje oficial.
     * @param {Array} eventsList
     * @param {{referenceDate?: Date, policiaTitular?: string, onAlertBanner?: Function}} [options]
     * @returns {Promise<Array>} Lista de alarmas disparadas en esta evaluación
     */
    async function evaluateActiveShiftMinuteAlarms(eventsList, options = {}) {
        const now = (options.referenceDate instanceof Date && !isNaN(options.referenceDate.getTime()))
            ? options.referenceDate
            : new Date();
        const alarms = computeShiftEntryExitAlarms(eventsList, now, options.policiaTitular || "");
        const meta = loadNotifMeta();
        const triggered = [];

        for (const alarm of alarms) {
            const diffMs = now.getTime() - alarm.triggerAt.getTime();
            // Ventana de disparo: desde el instante exacto del minuto de alarma hasta +90 segundos
            if (diffMs >= -5000 && diffMs <= 90 * 1000) {
                const fireKey = `shift_alarm_${alarm.alarmId}`;
                if (!meta.firedAlertKeys[fireKey]) {
                    meta.firedAlertKeys[fireKey] = now.toISOString();
                    saveNotifMeta(meta);

                    playAlarmSound();
                    await dispatchImmediateNotification({
                        title: alarm.title,
                        body: alarm.message,
                        targetDate: alarm.fechaServicio
                    });

                    if (typeof options.onAlertBanner === 'function') {
                        options.onAlertBanner({
                            tomorrowYMD: alarm.fechaServicio,
                            title: alarm.title,
                            body: alarm.message
                        });
                    }
                    triggered.push(alarm);
                }
            }
        }

        return triggered;
    }

    /**
     * Determina la ventana de sincronización diaria actual (3 veces al día: 08:00, 14:00, 20:00).
     * @param {Date} [now=new Date()]
     * @returns {string} Clave de ventana ej. "2026-11-25_slot_14"
     */
    function getCurrentDailySyncSlot(now = new Date()) {
        const utils = getUtilsRef();
        const ymd = utils.getLocalYMD(now);
        const h = now.getHours();
        let slot = "08";
        if (h >= 20) slot = "20";
        else if (h >= 14) slot = "14";
        else if (h >= 8) slot = "08";
        else slot = "00";
        return `${ymd}_slot_${slot}`;
    }

    /**
     * Ejecuta la verificación periódica de la base de datos (3 veces al día: 08:00, 14:00 y 20:00 hs)
     * para detectar cambios nuevos en Google Sheets / SQLite y actualizar las alertas de servicios próximos.
     * @param {{
     *   fetchCloudServices: () => Promise<Array|null>,
     *   getLocalEvents: () => Array,
     *   onNewChangesDetected: (newEvents: Array, addedCount: number) => void,
     *   onAlertBanner?: (alertInfo: Object) => void,
     *   policiaTitular?: string,
     *   force?: boolean
     * }} callbacks
     * @returns {Promise<{checked: boolean, changesDetected: boolean, slot: string}>}
     */
    async function runPeriodicDatabaseCheck(callbacks) {
        const now = new Date();
        const currentSlot = getCurrentDailySyncSlot(now);
        const meta = loadNotifMeta();

        if (callbacks && typeof callbacks.hasLinkedCloud === 'function' && !callbacks.hasLinkedCloud()) {
            const currentLocalEvents = (callbacks && typeof callbacks.getLocalEvents === 'function')
                ? callbacks.getLocalEvents()
                : [];
            await scheduleServiceReminders(currentLocalEvents, {
                policiaTitular: callbacks ? callbacks.policiaTitular : "",
                onAlertBanner: callbacks ? callbacks.onAlertBanner : undefined
            });
            return { checked: false, changesDetected: false, slot: currentSlot };
        }

        // 1. Vaciado silencioso en segundo plano de altas/ediciones offline pendientes en sync_outbox
        if (callbacks && typeof callbacks.flushOutbox === 'function') {
            try {
                await callbacks.flushOutbox();
            } catch (_) {}
        }

        const shouldRunCloudRead = Boolean(callbacks && callbacks.force) || (meta.lastDbSyncSlot !== currentSlot);
        let changesDetected = false;

        if (shouldRunCloudRead && callbacks && typeof callbacks.fetchCloudServices === 'function') {
            try {
                const [cloudData, remotePrecarton] = await Promise.all([
                    callbacks.fetchCloudServices(),
                    typeof callbacks.fetchCloudPrecarton === 'function' ? callbacks.fetchCloudPrecarton() : Promise.resolve(null)
                ]);
                meta.lastDbSyncSlot = currentSlot;
                meta.lastSyncTimestamp = now.toISOString();

                const srvLen = Array.isArray(cloudData) ? cloudData.length : 0;
                const precLen = Array.isArray(remotePrecarton) ? remotePrecarton.length : 0;
                if (srvLen > 0 || precLen > 0) {
                    const newHash = `${srvLen}_${precLen}_${JSON.stringify((cloudData || []).slice(0, 25))}_${JSON.stringify((remotePrecarton || []).slice(0, 25))}`;
                    if (meta.knownEventsHash && meta.knownEventsHash !== newHash) {
                        changesDetected = true;
                        await dispatchImmediateNotification({
                            title: "🔄 Base de Datos Actualizada",
                            body: `Se detectaron nuevos cambios en la programación de servicios (${srvLen + precLen} registros activos).`
                        });
                        if (typeof callbacks.onNewChangesDetected === 'function') {
                            callbacks.onNewChangesDetected(cloudData, remotePrecarton);
                        }
                    }
                    meta.knownEventsHash = newHash;
                }
                saveNotifMeta(meta);
            } catch (err) {
                console.warn("[AlfaNotifications] Lectura periódica en modo local (Offline):", err);
            }
        }

        const currentEvents = (callbacks && typeof callbacks.getLocalEvents === 'function')
            ? callbacks.getLocalEvents()
            : [];

        await scheduleServiceReminders(currentEvents, {
            policiaTitular: callbacks ? callbacks.policiaTitular : "",
            onAlertBanner: callbacks ? callbacks.onAlertBanner : undefined
        });

        return {
            checked: shouldRunCloudRead,
            changesDetected,
            slot: currentSlot
        };
    }

    /**
     * Inicia el demonio de monitoreo en la aplicación:
     * - Solicita permisos de notificación al instalar/iniciar.
     * - Registra el listener de toque en notificación nativa de Android para posicionar el calendario en la fecha del servicio.
     * - Verifica las 3 lecturas diarias (08:00, 14:00, 20:00) y las 2 alertas diarias (09:00 y 20:00 del día previo).
     * @param {Object} callbacks 
     */
    async function initNotificationEngine(callbacks = {}) {
        await requestNotificationPermissions();

        const nativePlugin = getNativeLocalNotificationsPlugin();
        if (nativePlugin && typeof nativePlugin.addListener === 'function') {
            try {
                nativePlugin.addListener('localNotificationActionPerformed', (notificationAction) => {
                    const extra = (notificationAction && notificationAction.notification && notificationAction.notification.extra) || {};
                    if (extra.targetDate && typeof callbacks.onNavigateToServiceDate === 'function') {
                        callbacks.onNavigateToServiceDate(extra.targetDate);
                    }
                });
            } catch (_) {}
        }

        await runPeriodicDatabaseCheck({ ...callbacks, force: false });

        if (_checkIntervalId) clearInterval(_checkIntervalId);
        if (_alarmMinuteIntervalId) clearInterval(_alarmMinuteIntervalId);
        // Revisar cada 15 minutos si se alcanzó una de las 3 ventanas diarias de lectura (08:00, 14:00, 20:00) o las 2 alertas (09:00, 20:00)
        // y revisar cada 20 segundos las alarmas exactas 1 minuto antes del ingreso y cierre de servicio adicional
        if (typeof window !== 'undefined') {
            _checkIntervalId = setInterval(() => {
                runPeriodicDatabaseCheck({ ...callbacks, force: false });
            }, 15 * 60 * 1000);

            _alarmMinuteIntervalId = setInterval(() => {
                const currentEvents = (callbacks && typeof callbacks.getLocalEvents === 'function')
                    ? callbacks.getLocalEvents()
                    : [];
                evaluateActiveShiftMinuteAlarms(currentEvents, {
                    policiaTitular: callbacks ? callbacks.policiaTitular : "",
                    onAlertBanner: callbacks ? callbacks.onAlertBanner : undefined
                });
            }, 20 * 1000);

            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') {
                    runPeriodicDatabaseCheck({ ...callbacks, force: false });
                }
            });

            // Listener nativo Android APK (@capacitor/app) para sincronizar en segundo plano al reanudar la app
            const capAppPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
            if (capAppPlugin && typeof capAppPlugin.addListener === 'function') {
                try {
                    capAppPlugin.addListener('appStateChange', ({ isActive }) => {
                        if (isActive) {
                            runPeriodicDatabaseCheck({ ...callbacks, force: false });
                        }
                    });
                } catch (_) {}
            }
        }
    }

    /**
     * Retorna el estado diagnóstico del motor de notificaciones.
     * @returns {{permissionGranted: boolean, lastDbSyncSlot: string, lastSyncTimestamp: string, dailySyncHours: number[], dayBeforeAlertHours: number[]}}
     */
    function getNotificationEngineStatus() {
        const meta = loadNotifMeta();
        let granted = meta.permissionGranted;
        if (typeof window !== 'undefined' && 'Notification' in window) {
            granted = granted || (Notification.permission === 'granted');
        }
        return {
            permissionGranted: granted,
            lastDbSyncSlot: meta.lastDbSyncSlot || "Pendiente",
            lastSyncTimestamp: meta.lastSyncTimestamp || "",
            dailySyncHours: DAILY_SYNC_HOURS,
            dayBeforeAlertHours: DAY_BEFORE_ALERT_HOURS
        };
    }

    return {
        DAILY_SYNC_HOURS,
        DAY_BEFORE_ALERT_HOURS,
        MSG_ALARMA_INGRESO_SVC,
        MSG_ALARMA_CIERRE_SVC,
        playAlarmSound,
        parseShiftAlarmWindows,
        computeShiftEntryExitAlarms,
        evaluateActiveShiftMinuteAlarms,
        requestNotificationPermissions,
        computeUpcomingServiceAlerts,
        dispatchImmediateNotification,
        scheduleServiceReminders,
        getCurrentDailySyncSlot,
        runPeriodicDatabaseCheck,
        initNotificationEngine,
        getNotificationEngineStatus
    };
}));
