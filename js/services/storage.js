/**
 * @file storage.js
 * @description Servicio de almacenamiento local limpio (arranque desde cero, sin datos precargados)
 * y puente con AlfaDatabase (SQLite/IndexedDB).
 * Compatible con entornos de Navegador (window.AlfaStorage) y Node.js (CommonJS).
 */

(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        // Entorno Node.js
        module.exports = factory();
    } else {
        // Entorno Navegador
        root.AlfaStorage = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const CATEGORIAS = ["A", "AP", "B", "BP", "E", "HE", "HO"];
    const MASTER_DATA_VERSION_KEY = "alfa_clean_start_v33";

    // Tarifas horarias vigentes actualizadas (arranque limpio sin policías, empresas ni turnos precargados)
    const defaultConfig = {
        A: 15427.35,
        AP: 17475.92,
        B: 17475.92,
        BP: 19279.49,
        E: 12163.40,
        HE: 6703.58,
        HO: 9385.01
    };

    // Arranque desde cero: sin policías ni empresas precargados
    const defaultPolicias = [];
    const defaultEmpresas = {};

    /**
     * Obtiene la instancia de AlfaDatabase si está disponible en el entorno.
     * @returns {Object|null}
     */
    function getDatabaseRef() {
        if (typeof window !== 'undefined' && window.AlfaDatabase) return window.AlfaDatabase;
        try {
            if (typeof require === 'function') return require('./database.js');
        } catch (_) { }
        return null;
    }

    /**
     * Carga el estado inicial del sistema desde Base Local.
     * En una instalación nueva la aplicación inicia completamente limpia (0 policías, 0 empresas,
     * 0 turnos y tarifas en 0), lista para que el usuario cargue sus propios datos.
     * @param {Object} helpers - Instancia del módulo AlfaUtils.
     * @returns {Object} Estado inicial parseado.
     */
    function initStorage(helpers) {
        const safeParse = (helpers && helpers.safeParse) ? helpers.safeParse : (storage, key, fb) => fb;
        const storageObj = (typeof localStorage !== 'undefined') ? localStorage : {};

        let rawConfig = safeParse(storageObj, "config_alfas", null);
        let config = { ...defaultConfig };
        if (rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)) {
            const hasNonZeroRate = CATEGORIAS.some(cat => Number(rawConfig[cat]) > 0);
            if (hasNonZeroRate) {
                CATEGORIAS.forEach(cat => {
                    const val = Number(rawConfig[cat]);
                    config[cat] = (Number.isFinite(val) && val > 0) ? val : defaultConfig[cat];
                });
            }
        }

        let policiasRaw = safeParse(storageObj, "policias", defaultPolicias);
        let policias = (Array.isArray(policiasRaw) ? policiasRaw : []).map(item =>
            typeof item === "string"
                ? { nombre: item.trim(), jerarquia: "" }
                : { nombre: String((item && item.nombre) || "").trim(), jerarquia: String((item && item.jerarquia) || "").trim() }
        ).filter(p => p.nombre);

        let empresas = safeParse(storageObj, "empresas", defaultEmpresas);
        if (!empresas || typeof empresas !== 'object' || Array.isArray(empresas)) {
            empresas = {};
        }
        Object.keys(empresas).forEach(nombre => {
            if (Array.isArray(empresas[nombre])) {
                empresas[nombre] = { turnos: empresas[nombre], catSemana: "A", catFinde: "AP" };
            }
        });

        let coloresPolicia = safeParse(storageObj, "colores_policia", {});
        if (!coloresPolicia || typeof coloresPolicia !== 'object' || Array.isArray(coloresPolicia)) {
            coloresPolicia = {};
        }
        const fixedTones = [
            '#0d9488', '#7c3aed', '#d97706', '#db2777', '#059669',
            '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#4f46e5',
            '#be123c', '#15803d', '#b45309', '#6d28d9', '#0f766e'
        ];
        const forbiddenButtonBlues = ['#2563eb', '#1e40af', '#3b82f6', '#1d4ed8'];
        policias.forEach((p, idx) => {
            const currentCol = String(coloresPolicia[p.nombre] || "").toLowerCase();
            if (!currentCol || forbiddenButtonBlues.includes(currentCol)) {
                coloresPolicia[p.nombre] = fixedTones[idx % fixedTones.length];
            }
        });

        if (typeof localStorage !== 'undefined') {
            if (localStorage.getItem("config_alfas") === null) {
                localStorage.setItem("config_alfas", JSON.stringify(config));
            }
            if (localStorage.getItem("policias") === null) {
                localStorage.setItem("policias", JSON.stringify(policias));
            }
            if (localStorage.getItem("empresas") === null) {
                localStorage.setItem("empresas", JSON.stringify(empresas));
            }
            if (localStorage.getItem("eventos") === null) {
                localStorage.setItem("eventos", JSON.stringify([]));
            }
            const nextColorsStr = JSON.stringify(coloresPolicia);
            if (localStorage.getItem("colores_policia") !== nextColorsStr) {
                localStorage.setItem("colores_policia", nextColorsStr);
            }
            localStorage.setItem(MASTER_DATA_VERSION_KEY, "true");
        }

        // Solo abrir conexión local al inicializar/leer; evitar reescribir las 6 tablas IndexedDB en cada cambio de solapa
        const db = getDatabaseRef();
        if (db && typeof db.initDatabase === 'function') {
            db.initDatabase().catch(() => { });
        }

        return {
            CATEGORIAS,
            config,
            policias,
            empresas,
            coloresPolicia
        };
    }

    function savePolicias(policiasList, coloresMap) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("policias", JSON.stringify(policiasList));
        }
        const db = getDatabaseRef();
        if (db) db.syncStateToLocalDB({ policias: policiasList, coloresPolicia: coloresMap });
    }

    function saveEmpresas(empresasMap) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("empresas", JSON.stringify(empresasMap));
        }
        const db = getDatabaseRef();
        if (db) db.syncStateToLocalDB({ empresas: empresasMap });
    }

    function saveConfig(configMap) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("config_alfas", JSON.stringify(configMap));
        }
        const db = getDatabaseRef();
        if (db) db.syncStateToLocalDB({ config: configMap });
    }

    function saveColores(coloresMap) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("colores_policia", JSON.stringify(coloresMap));
        }
    }

    function saveEventos(eventosList) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("eventos", JSON.stringify(eventosList));
        }
        const db = getDatabaseRef();
        if (db) db.syncStateToLocalDB({ eventos: eventosList });
    }

    function normalizeTurnoLocal(rawTurno) {
        if (typeof window !== 'undefined' && window.AlfaUtils && typeof window.AlfaUtils.normalizeTurnoValue === 'function') {
            return window.AlfaUtils.normalizeTurnoValue(rawTurno);
        }
        const str = String(rawTurno || '').trim().replace(/^'+/, '').trim();
        const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
        if (isoMatch) return `${isoMatch[3]}-${isoMatch[2]}`;
        const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-]\d{4}$/);
        if (dmyMatch) return `${dmyMatch[1].padStart(2, '0')}-${dmyMatch[2].padStart(2, '0')}`;
        return str;
    }

    function normalizeAndDedupePrecarton(list) {
        if (!Array.isArray(list)) return [];
        const seen = new Set();
        const out = [];
        list.forEach(item => {
            if (!item || typeof item !== 'object') return;
            const fecha = String(item.fecha || item.Fecha || '').split('T')[0].trim();
            const empresa = String(item.empresa || item.Empresa || '').trim();
            const policia = String(item.policia || item.Policia || '').trim();
            const turno = normalizeTurnoLocal(item.turno || item.Turno || '');
            if (!fecha || !empresa || !policia) return;
            const key = `${fecha}_${empresa.toUpperCase()}_${policia.toUpperCase()}_${turno}`;
            if (seen.has(key)) return;
            seen.add(key);
            out.push({
                dia: String(item.dia || item.Dia || '').trim(),
                fecha,
                empresa,
                policia,
                turno
            });
        });
        return out;
    }

    function loadPrecartonRegistros() {
        if (typeof localStorage === 'undefined') return [];
        try {
            const raw = localStorage.getItem("precarton_registros");
            const parsed = raw ? JSON.parse(raw) : [];
            const cleaned = normalizeAndDedupePrecarton(parsed);
            if (Array.isArray(parsed) && cleaned.length !== parsed.length) {
                localStorage.setItem("precarton_registros", JSON.stringify(cleaned));
            }
            return cleaned;
        } catch (_) {
            return [];
        }
    }

    function savePrecartonRegistros(precartonList) {
        const safeList = normalizeAndDedupePrecarton(precartonList);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem("precarton_registros", JSON.stringify(safeList));
        }
        return safeList;
    }

    return {
        CATEGORIAS,
        defaultConfig,
        defaultPolicias,
        defaultEmpresas,
        initStorage,
        savePolicias,
        saveEmpresas,
        saveConfig,
        saveColores,
        saveEventos,
        loadPrecartonRegistros,
        savePrecartonRegistros
    };
}));
