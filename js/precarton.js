/**
 * @file precarton.js
 * @description Controlador modularizado y seguro (Anti-XSS) para la Planilla Mensual de Turnos (Precartón).
 * - Botones de precartones en grilla de 4 por línea (máximo 2 líneas).
 * - Selector múltiple de días (1..31) para filtrar qué días mostrar en pantalla y exportar al PDF.
 * - Exportación de PDF siempre en formato VERTICAL A4 ('portrait').
 * - Captura de imagen del Precartón mediante Cámara o Galería de Fotos identificada con un nombre personalizado.
 */

(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = factory();
    } else {
        root.AlfaPrecarton = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const FOTOS_PRECARTON_KEY = 'alfa_fotos_precarton_guardadas';
    const LOCAL_TITULAR_KEY = 'alfa_usuario_titular_local';

    const Utils = (typeof window !== 'undefined' && window.AlfaUtils) ? window.AlfaUtils : (typeof require === 'function' ? require('./utils/helpers.js') : {});
    const Calculator = (typeof window !== 'undefined' && window.AlfaCalculator) ? window.AlfaCalculator : (typeof require === 'function' ? require('./services/calculator.js') : {});
    const Storage = (typeof window !== 'undefined' && window.AlfaStorage) ? window.AlfaStorage : (typeof require === 'function' ? require('./services/storage.js') : {});
    const CloudSync = (typeof window !== 'undefined' && window.AlfaCloudSync) ? window.AlfaCloudSync : (typeof require === 'function' ? require('./services/cloudSync.js') : {});
    const PlatformPC = (typeof window !== 'undefined' && window.AlfaPlatformPC) ? window.AlfaPlatformPC : (typeof require === 'function' ? require('./services/platformPc.js') : {});
    const PlatformAPK = (typeof window !== 'undefined' && window.AlfaPlatformAPK) ? window.AlfaPlatformAPK : (typeof require === 'function' ? require('./services/platformApk.js') : {});

    const escapeHTML = Utils.escapeHTML;
    const formatearTurno = Utils.formatearTurno;

    const state = Storage.initStorage(Utils);
    let policias = state.policias;
    let empresas = state.empresas;
    let config = state.config;
    let coloresPolicia = state.coloresPolicia;
    let _ultimoPdfDoc = null;
    let _ultimoPdfFileName = "";
    let _ultimoPdfNativeUri = "";
    let _ultimoPdfBlobUrl = null;
    let _diasSeleccionadosSet = new Set(); // Conjunto de días seleccionados para filtrar y exportar a PDF (vacío = todos)
    let _fotoTemporalDataUrl = "";
    let _modoFiltroFotosPrecarton = "mes-empresa";
    let _savedScrollYBeforeFullscreen = 0;
    let _precartonCloudSyncTimer = null;

    function safeParse(key, fallback) {
        return Utils.safeParse(typeof localStorage !== 'undefined' ? localStorage : {}, key, fallback);
    }

    function mostrarNotificacion(msg, color = "var(--primary)") {
        const notifElem = document.getElementById("notificacion");
        if (!notifElem) return;
        notifElem.style.background = Utils.sanitizeColor(color, "var(--primary)");
        notifElem.textContent = msg;
        notifElem.classList.add("show");
        setTimeout(() => notifElem.classList.remove("show"), 3200);
    }

    function clavePlanilla(empresa, mes, anio) {
        return `planilla_${empresa}_${anio}_${mes}`;
    }

    /**
     * Obtiene el nombre del Policía Titular de la cuenta Gmail activa.
     * @returns {string}
     */
    function obtenerPoliciaTitularCuenta() {
        if (CloudSync && typeof CloudSync.getLinkedGmailAccount === 'function') {
            const acc = CloudSync.getLinkedGmailAccount();
            if (acc && acc.policiaTitular) {
                return String(acc.policiaTitular).trim();
            }
        }
        if (typeof localStorage !== 'undefined') {
            const localTitular = localStorage.getItem(LOCAL_TITULAR_KEY);
            if (localTitular && localTitular.trim()) {
                return localTitular.trim();
            }
        }
        return "";
    }

    /**
     * Determina si un efectivo asignado en el Precartón es el Policía Titular de la cuenta activa.
     * Si existe un titular configurado y el efectivo es otro compañero, retorna `false` para guardarlo
     * en la solapa `PRECARTON` y mostrarlo en color gris claro en el calendario.
     * @param {string} nombrePolicia
     * @param {string} [titularOverride]
     * @returns {boolean}
     */
    function esPoliciaTitularDeCuenta(nombrePolicia, titularOverride) {
        const cleanPol = String(nombrePolicia || "").trim().toLowerCase();
        const titular = String(titularOverride !== undefined ? titularOverride : obtenerPoliciaTitularCuenta()).trim().toLowerCase();
        if (!titular) return true;
        return cleanPol === titular;
    }

    function obtenerEtiquetaCompletaPolicia(nombrePol) {
        if (!nombrePol) return "";
        if (nombrePol === "Feriado") return "FERIADO";
        const found = policias.find(p => p.nombre.toLowerCase() === String(nombrePol).toLowerCase());
        if (!found) return String(nombrePol);
        return found.jerarquia ? `${found.jerarquia} ${found.nombre}` : found.nombre;
    }

    function initEmpresas() {
        const sel = document.getElementById("selEmpresa");
        if (!sel) return;
        sel.innerHTML = "";
        const empKeys = Object.keys(empresas || {});
        if (empKeys.length === 0) {
            let op = document.createElement("option");
            op.value = "";
            op.textContent = "-- Sin empresas cargadas (ir a Config.) --";
            sel.appendChild(op);
            return;
        }
        empKeys.forEach(e => {
            let op = document.createElement("option");
            op.value = e;
            const turnosCount = ((empresas[e] || {}).turnos || []).length;
            op.textContent = `${e} (${turnosCount} turnos)`;
            sel.appendChild(op);
        });
    }

    /**
     * IMAGEN 4: Renderiza los botones de Precartones en una grilla de 4 por línea (máximo 2 líneas).
     */
    function actualizarBarraPrecartonesMes() {
        const cont = document.getElementById("barraPrecartonesMes");
        const selEmp = document.getElementById("selEmpresa");
        const selMes = document.getElementById("selMes");
        const selAnio = document.getElementById("selAnio");
        if (!cont || !selEmp || !selMes || !selAnio) return;

        const empKeys = Object.keys(empresas || {});
        if (empKeys.length === 0) {
            cont.innerHTML = `<span class="precarton-loaded-label">Sin empresas cargadas aún. Agregue sus empresas en Configuraciones → 5. Gestión de Empresas.</span>`;
            return;
        }

        const empActual = selEmp.value;
        const mes = parseInt(selMes.value, 10);
        const anio = parseInt(selAnio.value, 10);
        const mesStr = (mes + 1).toString().padStart(2, '0');
        const prefijoFecha = `${anio}-${mesStr}-`;
        const eventos = safeParse("eventos", []);

        let html = `<span class="precarton-loaded-label">Precartones en ${escapeHTML(MESES[mes])} ${escapeHTML(anio)} (4 por línea):</span>`;
        html += `<div class="precarton-loaded-grid-4col">`;

        empKeys.slice(0, 8).forEach(empName => {
            const clave = clavePlanilla(empName, mes, anio);
            const planillaLocal = safeParse(clave, {});
            const countLocal = Object.values(planillaLocal).filter(Boolean).length;
            const countCal = eventos.filter(ev =>
                ev.start && String(ev.start).startsWith(prefijoFecha) &&
                ev.extendedProps && ev.extendedProps.empresa === empName
            ).length;
            const totalTurnosCargados = Math.max(countLocal, countCal);
            const isLoaded = totalTurnosCargados > 0;
            const isCurrent = empName === empActual;
            const empColor = Utils.sanitizeColor
                ? Utils.sanitizeColor(Utils.getEmpresaColor ? Utils.getEmpresaColor(empName) : '#2563eb', '#2563eb')
                : '#2563eb';

            html += `
                <button type="button" class="precarton-chip ${isLoaded ? 'loaded' : ''} ${isCurrent ? 'current' : ''}"
                        style="border-left: 4px solid ${empColor}"
                        data-emp-name="${escapeHTML(empName)}">
                    <span>${isLoaded ? '✅' : '➕'} ${escapeHTML(empName)}</span>
                    <span>(${totalTurnosCargados})</span>
                </button>
            `;
        });

        html += `</div>`;
        cont.innerHTML = html;
        cont.querySelectorAll('button[data-emp-name]').forEach(btn => {
            btn.addEventListener('click', () => {
                seleccionarEmpresaRapido(btn.dataset.empName || '');
            });
        });
    }

    function seleccionarEmpresaRapido(empName) {
        const selEmp = document.getElementById("selEmpresa");
        if (!selEmp) return;
        selEmp.value = empName;
        generarPlanilla();
    }

    function mostrarDatosEmpresa(empresa) {
        const emp = empresas[empresa] || {};
        const bloque = document.getElementById("infoEmpresa");
        if (!bloque) return;

        function set(id, label, val) {
            const el = document.getElementById(id);
            if (!el) return;
            el.innerHTML = val ? `<b>${escapeHTML(label)}:</b> ${escapeHTML(val)} &nbsp;` : "";
        }

        set("infoEmpNroSrv", "N° Servicio", emp.nroServicio);
        set("infoEmpDomicilio", "Domicilio", emp.domicilio);
        set("infoEmpBarrio", "Barrio", emp.barrio);
        set("infoEmpTel", "Teléfono", emp.telefono);
        set("infoEmpRef", "Referente", emp.referente);
        set("infoEmpTelRef", "Tel. Referente", emp.telReferente);
        set("infoEmpPol", "Policía Encargado", emp.policiaEnc);
        set("infoEmpTelPol", "Tel. Policía Enc.", emp.telPoliciaEnc);

        const brRef = document.getElementById("brRef");
        const brPol = document.getElementById("brPol");
        if (brRef) brRef.style.display = (emp.referente || emp.telReferente) ? "" : "none";
        if (brPol) brPol.style.display = (emp.policiaEnc || emp.telPoliciaEnc) ? "" : "none";

        const hayAlgo = emp.nroServicio || emp.domicilio || emp.barrio || emp.telefono ||
            emp.referente || emp.telReferente || emp.policiaEnc || emp.telPoliciaEnc;
        bloque.style.display = hayAlgo ? "" : "none";
    }

    function construirOpcionesBasePolicias() {
        let html = `<option value="">— Sin asignar —</option>`;
        policias.forEach(p => {
            const nombre = typeof p === "object" ? p.nombre : String(p);
            const jerarquia = (typeof p === "object" && p.jerarquia) ? `${p.jerarquia} ` : "";
            html += `<option value="${escapeHTML(nombre)}">${escapeHTML(jerarquia + nombre)}</option>`;
        });
        html += `<option value="Feriado">Feriado</option>`;
        return html;
    }

    function generarSelect(cellKey, valorActual, cachedOptsHtml) {
        const safeKey = escapeHTML(cellKey);
        let opts = cachedOptsHtml || construirOpcionesBasePolicias();
        if (valorActual) {
            const safeTarget = `value="${escapeHTML(valorActual)}"`;
            if (opts.includes(safeTarget)) {
                opts = opts.replace(safeTarget, `${safeTarget} selected`);
            } else {
                opts += `<option value="${escapeHTML(valorActual)}" selected>${escapeHTML(valorActual)}</option>`;
            }
        }

        const labelCompleta = obtenerEtiquetaCompletaPolicia(valorActual);
        const tagVisibleClass = valorActual ? 'policia-selected-tag visible' : 'policia-selected-tag';

        return `
            <div class="turno-cell-wrap">
                <select data-key="${safeKey}" title="Asignar efectivo al turno" onchange="onCambioSelect(this)">${opts}</select>
                <div class="${tagVisibleClass}" id="tag_${safeKey}">${escapeHTML(labelCompleta)}</div>
            </div>
        `;
    }

    // =========================================================================
    // SELECTOR MÚLTIPLE DE DÍAS (PARA FILTRAR VISTA Y EXPORTAR A PDF VERTICAL A4)
    // =========================================================================

    function renderizarSelectorDiasMultiples(diasEnMes) {
        const grid = document.getElementById("grillaDiasSeleccionables");
        if (!grid) return;
        grid.innerHTML = "";
        for (let d = 1; d <= diasEnMes; d++) {
            const isSelected = _diasSeleccionadosSet.size === 0 || _diasSeleccionadosSet.has(d);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `day-pill-chk ${isSelected ? 'selected' : ''}`;
            btn.setAttribute("data-day-num", String(d));
            btn.textContent = String(d);
            btn.onclick = function () {
                toggleDiaSeleccionadoPrecarton(d, diasEnMes);
            };
            grid.appendChild(btn);
        }
        actualizarTextoBotonSelectorDias(diasEnMes);
    }

    function togglePanelSelectorDias() {
        const panel = document.getElementById("panelSelectorDiasMultiples");
        if (panel) panel.classList.toggle("open");
    }

    function toggleDiaSeleccionadoPrecarton(diaNum, diasEnMes) {
        // Si estaba en modo "Todos" (Set vacío), al tocar un día pasamos a seleccionar solo ese día
        if (_diasSeleccionadosSet.size === 0) {
            _diasSeleccionadosSet.add(diaNum);
        } else if (_diasSeleccionadosSet.has(diaNum)) {
            _diasSeleccionadosSet.delete(diaNum);
        } else {
            _diasSeleccionadosSet.add(diaNum);
        }
        renderizarSelectorDiasMultiples(diasEnMes);
        aplicarFiltroDiasSeleccionados();
    }

    function seleccionarTodosLosDiasPrecarton() {
        _diasSeleccionadosSet.clear();
        const rows = document.querySelectorAll("#cuerpoPlanilla tr");
        renderizarSelectorDiasMultiples(rows.length || 31);
        aplicarFiltroDiasSeleccionados();
    }

    function limpiarSeleccionDiasPrecarton() {
        _diasSeleccionadosSet.clear();
        _diasSeleccionadosSet.add(1);
        const rows = document.querySelectorAll("#cuerpoPlanilla tr");
        renderizarSelectorDiasMultiples(rows.length || 31);
        aplicarFiltroDiasSeleccionados();
    }

    function actualizarTextoBotonSelectorDias(diasEnMes) {
        const btn = document.getElementById("btnToggleSelectorDias");
        if (!btn) return;
        if (_diasSeleccionadosSet.size === 0 || _diasSeleccionadosSet.size >= diasEnMes) {
            btn.textContent = `📅 Todos los días (${diasEnMes})`;
        } else {
            const ordenados = Array.from(_diasSeleccionadosSet).sort((a, b) => a - b);
            const preview = ordenados.length <= 5 ? ordenados.join(", ") : `${ordenados.length} días elegidos`;
            btn.textContent = `📅 Días: ${preview}`;
        }
    }

    function aplicarFiltroDiasSeleccionados() {
        const rows = document.querySelectorAll("#cuerpoPlanilla tr");
        rows.forEach(r => {
            const diaNum = parseInt(r.getAttribute("data-dia"), 10);
            if (_diasSeleccionadosSet.size === 0 || _diasSeleccionadosSet.has(diaNum)) {
                r.style.display = "";
            } else {
                r.style.display = "none";
            }
        });
    }

    /**
     * verifica si un día del mes debe incluirse en la exportación a PDF según la selección activa.
     * @param {number} diaNum 
     * @returns {boolean}
     */
    function isDiaIncluidoEnExportacion(diaNum) {
        return _diasSeleccionadosSet.size === 0 || _diasSeleccionadosSet.has(Number(diaNum));
    }

    function generarPlanilla() {
        const selEmp = document.getElementById("selEmpresa");
        const selMes = document.getElementById("selMes");
        const selAnio = document.getElementById("selAnio");
        if (!selEmp || !selMes || !selAnio) return;

        const empresa = selEmp.value;
        const mes = parseInt(selMes.value, 10);
        const anio = parseInt(selAnio.value, 10);
        const turnos = (empresas[empresa] || {}).turnos || [];
        const clave = clavePlanilla(empresa, mes, anio);
        const guardado = safeParse(clave, {});

        const sub = document.getElementById("subtitulo");
        if (!empresa || !empresas[empresa]) {
            if (sub) sub.textContent = "Sin empresas cargadas — Ingrese a Configuraciones → 5. Gestión de Empresas";
            mostrarDatosEmpresa("");
            const theadEmpty = document.getElementById("cabeceraPlanilla");
            const tbodyEmpty = document.getElementById("cuerpoPlanilla");
            if (theadEmpty) theadEmpty.innerHTML = `<tr><th>Estado de Precartón</th></tr>`;
            if (tbodyEmpty) {
                tbodyEmpty.innerHTML = `<tr><td class="text-muted-sm">Aplicación lista desde cero. Cargue sus empresas y policías en <b>Configuraciones</b> para generar la planilla mensual.</td></tr>`;
            }
            actualizarBarraPrecartonesMes();
            renderizarGaleriaFotosPrecarton();
            return;
        }
        if (sub) sub.textContent = `${empresa} — ${MESES[mes] || ''} ${anio} (${turnos.length} grupos horarios)`;
        mostrarDatosEmpresa(empresa);

        const thead = document.getElementById("cabeceraPlanilla");
        if (thead) {
            thead.innerHTML = `<tr>
                <th>Día</th><th>Fecha</th>
                ${turnos.map((t, i) => `<th class="turno-header-${i % 5}">${escapeHTML(formatearTurno(t))}</th>`).join("")}
            </tr>`;
        }

        const eventos = safeParse("eventos", []);
        const precartonRegistros = Storage.loadPrecartonRegistros ? Storage.loadPrecartonRegistros() : safeParse("precarton_registros", []);
        const mesStr = (mes + 1).toString().padStart(2, '0');
        const prefijoFecha = `${anio}-${mesStr}-`;

        const tbody = document.getElementById("cuerpoPlanilla");
        if (!tbody) return;
        tbody.innerHTML = "";
        const diasEnMes = new Date(anio, mes + 1, 0).getDate();
        const basePolOptionsHtml = construirOpcionesBasePolicias();
        const frag = document.createDocumentFragment();

        for (let dia = 1; dia <= diasEnMes; dia++) {
            const fecha = new Date(anio, mes, dia);
            const diaSemana = fecha.getDay();
            const esFinde = diaSemana === 0 || diaSemana === 6;
            const tr = document.createElement("tr");
            tr.setAttribute("data-dia", String(dia));
            if (esFinde) tr.className = "finde";

            tr.innerHTML = `
                <td>${escapeHTML(DIAS[diaSemana])}</td>
                <td>${escapeHTML(dia)}/${escapeHTML(mesStr)}</td>
            `;

            const fechaIso = `${prefijoFecha}${dia.toString().padStart(2, '0')}`;

            turnos.forEach((turno, idx) => {
                const cellKey = `${dia}_${idx}`;
                let valorGuardado = guardado[cellKey] || "";

                if (!valorGuardado) {
                    const evRel = eventos.find(e =>
                        e.start === fechaIso &&
                        e.extendedProps &&
                        e.extendedProps.empresa === empresa &&
                        e.extendedProps.turno === turno
                    );
                    if (evRel) {
                        valorGuardado = evRel.extendedProps.policia;
                    } else if (Array.isArray(precartonRegistros)) {
                        const preRel = precartonRegistros.find(r =>
                            String(r.fecha || "").split("T")[0] === fechaIso &&
                            String(r.empresa || "") === empresa &&
                            String(r.turno || "") === turno
                        );
                        if (preRel && preRel.policia) {
                            valorGuardado = preRel.policia;
                        }
                    }
                }

                const td = document.createElement("td");
                td.className = `turno-col-${idx % 5}`;
                td.innerHTML = generarSelect(cellKey, valorGuardado, basePolOptionsHtml);
                tr.appendChild(td);
            });

            frag.appendChild(tr);
        }
        tbody.appendChild(frag);

        document.querySelectorAll(".planilla-table select").forEach(sel => {
            if (sel.value) sel.classList.add("asignado");
        });

        renderizarSelectorDiasMultiples(diasEnMes);
        aplicarFiltroDiasSeleccionados();
        actualizarBarraPrecartonesMes();
        renderizarGaleriaFotosPrecarton();
    }

    function onCambioSelect(sel) {
        if (!sel) return;
        if (sel.value) sel.classList.add("asignado");
        else sel.classList.remove("asignado");

        const key = sel.getAttribute("data-key");
        const tagEl = document.getElementById(`tag_${key}`);
        if (tagEl) {
            if (sel.value) {
                tagEl.textContent = obtenerEtiquetaCompletaPolicia(sel.value);
                tagEl.classList.add("visible");
            } else {
                tagEl.textContent = "";
                tagEl.classList.remove("visible");
            }
        }
        // Persistir en tiempo real para que el cambio quede guardado en PRECARTON / Calendario inmediatamente
        persistirPlanillaActual(true);
    }

    // =========================================================================
    // CAPTURA DE FOTO DEL PRECARTÓN (CÁMARA O GALERÍA) CON NOMBRE PERSONALIZADO
    // =========================================================================

    function abrirModalCapturaFotoPrecarton(modo) {
        const inputId = modo === 'camera' ? 'inputCamaraPrecarton' : 'inputGaleriaPrecarton';
        const inputEl = document.getElementById(inputId);
        if (!inputEl) return;
        if (modo === 'camera') {
            inputEl.setAttribute('capture', 'environment');
        } else {
            inputEl.removeAttribute('capture');
        }
        inputEl.click();
    }

    function procesarImagenPrecartonSeleccionada(evt) {
        const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
        if (!file) return;
        if (file.type && !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
            evt.target.value = "";
            return mostrarNotificacion("Formato de imagen no permitido (solo PNG, JPG, WEBP o GIF)", "var(--danger)");
        }
        if (file.size && file.size > 8 * 1024 * 1024) {
            evt.target.value = "";
            return mostrarNotificacion("La imagen supera el máximo permitido de 8 MB", "var(--warning)");
        }

        const reader = new FileReader();
        reader.onload = function (e) {
            const rawDataUrl = e && e.target ? e.target.result : "";
            if (Utils.isSafeImageDataUrl && !Utils.isSafeImageDataUrl(rawDataUrl)) {
                return mostrarNotificacion("Archivo de imagen inválido o inseguro", "var(--danger)");
            }
            _fotoTemporalDataUrl = rawDataUrl;
            const previewImg = document.getElementById("previewFotoPrecartonImg");
            if (previewImg) previewImg.src = _fotoTemporalDataUrl;

            const emp = document.getElementById("selEmpresa") ? document.getElementById("selEmpresa").value : "Precarton";
            const mesIdx = document.getElementById("selMes") ? parseInt(document.getElementById("selMes").value, 10) : 0;
            const anio = document.getElementById("selAnio") ? document.getElementById("selAnio").value : "2026";
            const mesNombre = MESES[mesIdx] || "";
            const inputNombre = document.getElementById("inputNombrePersonalizadoFoto");
            if (inputNombre) {
                inputNombre.value = `Precartón ${emp} - ${mesNombre} ${anio}`;
            }
            const metaInfo = document.getElementById("metaIdentificacionFotoPrecarton");
            if (metaInfo) {
                metaInfo.textContent = `📌 Empresa: ${emp}  |  Mes: ${mesNombre}  |  Año: ${anio}`;
            }

            const modal = document.getElementById("modalNombreFotoPrecarton");
            if (modal) modal.style.display = "flex";
        };
        reader.readAsDataURL(file);
        evt.target.value = "";
    }

    function cerrarModalFotoPrecarton() {
        const modal = document.getElementById("modalNombreFotoPrecarton");
        if (modal) modal.style.display = "none";
        _fotoTemporalDataUrl = "";
    }

    async function guardarFotoPrecartonConNombre() {
        const inputNombre = document.getElementById("inputNombrePersonalizadoFoto");
        const nombrePersonalizado = (inputNombre ? inputNombre.value.trim() : "") || `Precartón_${Date.now()}`;
        if (!_fotoTemporalDataUrl) {
            return mostrarNotificacion("Seleccione o capture una imagen primero", "var(--danger)");
        }

        const emp = document.getElementById("selEmpresa") ? document.getElementById("selEmpresa").value : "";
        const mesIdx = document.getElementById("selMes") ? parseInt(document.getElementById("selMes").value, 10) : new Date().getMonth();
        const anioVal = document.getElementById("selAnio") ? parseInt(document.getElementById("selAnio").value, 10) : new Date().getFullYear();
        const mesNombre = MESES[mesIdx] || "";

        const fotosList = safeParse(FOTOS_PRECARTON_KEY, []);
        const nuevoItem = {
            id: `foto_${Date.now()}`,
            nombre: nombrePersonalizado,
            empresa: emp,
            mes: mesIdx,
            mesNombre: mesNombre,
            anio: anioVal,
            fechaCaptura: new Date().toLocaleString('es-AR'),
            dataUrl: _fotoTemporalDataUrl
        };
        fotosList.unshift(nuevoItem);
        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(FOTOS_PRECARTON_KEY, JSON.stringify(fotosList.slice(0, 20)));
            } catch (_) {}
        }

        // Además guardarla en el sistema de archivos nativo de Android si corre en el APK
        const safeFileName = `${nombrePersonalizado.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
        const ctx = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isNativeAPK: false };
        if (ctx.isNativeAPK && PlatformAPK && typeof PlatformAPK.writeNativeFileAndroid === 'function') {
            await PlatformAPK.writeNativeFileAndroid(safeFileName, _fotoTemporalDataUrl);
        }

        cerrarModalFotoPrecarton();
        renderizarGaleriaFotosPrecarton();
        mostrarNotificacion(`📸 Imagen "${nombrePersonalizado}" (${emp} - ${mesNombre} ${anioVal}) guardada`, "var(--secondary)");
    }

    function eliminarFotoPrecartonGuardada(fotoId) {
        const fotosList = safeParse(FOTOS_PRECARTON_KEY, []).filter(f => f.id !== fotoId);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(FOTOS_PRECARTON_KEY, JSON.stringify(fotosList));
        }
        renderizarGaleriaFotosPrecarton();
    }

    function cambiarModoFiltroFotosPrecarton(nuevoModo) {
        _modoFiltroFotosPrecarton = nuevoModo || "mes-empresa";
        renderizarGaleriaFotosPrecarton();
    }

    /**
     * Filtra la lista de fotos guardadas según el Mes, Año, Empresa y modo de filtro seleccionado.
     * @param {Array} fotosList 
     * @param {{empresa?: string, mes?: number, anio?: number, modo?: string}} filterOpts 
     * @returns {Array}
     */
    function filterSavedPrecartonPhotos(fotosList, { empresa = "", mes = -1, anio = -1, modo = "mes-empresa" } = {}) {
        if (!Array.isArray(fotosList)) return [];
        if (modo === "todas") return fotosList;

        return fotosList.filter(f => {
            const fMes = (f.mes !== undefined && f.mes !== null) ? Number(f.mes) : -1;
            const fAnio = (f.anio !== undefined && f.anio !== null) ? Number(f.anio) : -1;
            const fEmp = String(f.empresa || "").trim();

            const matchMes = (mes === -1 || fMes === -1)
                ? (mes === -1 || String(f.nombre || "").toLowerCase().includes((MESES[mes] || "").toLowerCase()))
                : (fMes === Number(mes) && (anio === -1 || fAnio === -1 || fAnio === Number(anio)));
            const matchEmp = !empresa || !fEmp || fEmp === empresa;

            if (modo === "mes") return matchMes;
            if (modo === "empresa") return matchEmp;
            return matchMes && matchEmp;
        });
    }

    /**
     * Abre la imagen del Precartón seleccionada en un visor a Pantalla Completa dentro de la aplicación
     * guardando la posición actual de scroll para volver exactamente al mismo lugar al cerrar.
     * @param {string} fotoId 
     */
    function abrirVisorImagenPrecartonCompleta(fotoId) {
        const fotosList = safeParse(FOTOS_PRECARTON_KEY, []);
        const found = fotosList.find(f => f.id === fotoId) || fotosList[0];
        if (!found) return;

        if (typeof window !== 'undefined') {
            _savedScrollYBeforeFullscreen = window.scrollY || window.pageYOffset || 0;
        }

        const modal = document.getElementById("modalVisorImagenPrecarton");
        const imgEl = document.getElementById("imgVisorFullscreenPrecarton");
        const titEl = document.getElementById("tituloVisorImagenPrecarton");
        const subEl = document.getElementById("subtituloVisorImagenPrecarton");
        if (!modal || !imgEl) return;
        if (Utils.isSafeImageDataUrl && !Utils.isSafeImageDataUrl(found.dataUrl)) {
            return mostrarNotificacion("La imagen almacenada no tiene un formato seguro", "var(--danger)");
        }

        imgEl.src = found.dataUrl;
        if (titEl) titEl.textContent = `📸 ${found.nombre}`;
        if (subEl) {
            const periodoTxt = (found.mesNombre && found.anio) ? `${found.mesNombre} ${found.anio}` : found.fechaCaptura;
            subEl.textContent = `${found.empresa || 'Precartón'} • ${periodoTxt}`;
        }
        modal.style.display = "flex";
    }

    /**
     * Cierra el visor de imagen en pantalla completa y devuelve al usuario exactamente al mismo lugar.
     */
    function cerrarVisorImagenPrecartonCompleta() {
        const modal = document.getElementById("modalVisorImagenPrecarton");
        if (modal) modal.style.display = "none";
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            window.scrollTo({ top: _savedScrollYBeforeFullscreen, behavior: 'instant' });
        }
    }

    function renderizarGaleriaFotosPrecarton() {
        const card = document.getElementById("cardGaleriaFotosPrecarton");
        const cont = document.getElementById("contenedorFotosPrecarton");
        const subFiltro = document.getElementById("subtituloFiltroFotosPrecarton");
        if (!card || !cont) return;

        const todasLasFotos = safeParse(FOTOS_PRECARTON_KEY, []);
        if (!Array.isArray(todasLasFotos) || todasLasFotos.length === 0) {
            card.classList.add("display-none");
            cont.innerHTML = "";
            return;
        }

        card.classList.remove("display-none");

        const empActual = document.getElementById("selEmpresa") ? document.getElementById("selEmpresa").value : "";
        const mesActual = document.getElementById("selMes") ? parseInt(document.getElementById("selMes").value, 10) : -1;
        const anioActual = document.getElementById("selAnio") ? parseInt(document.getElementById("selAnio").value, 10) : -1;
        const mesLabel = MESES[mesActual] || "";

        const fotosFiltradas = filterSavedPrecartonPhotos(todasLasFotos, {
            empresa: empActual,
            mes: mesActual,
            anio: anioActual,
            modo: _modoFiltroFotosPrecarton
        });

        if (subFiltro) {
            const etiquetasModo = {
                "mes-empresa": `Mostrando de ${empActual} en ${mesLabel} ${anioActual} (${fotosFiltradas.length} de ${todasLasFotos.length})`,
                "mes": `Mostrando todas las de ${mesLabel} ${anioActual} (${fotosFiltradas.length} de ${todasLasFotos.length})`,
                "empresa": `Mostrando todas las de ${empActual} (${fotosFiltradas.length} de ${todasLasFotos.length})`,
                "todas": `Mostrando todas las imágenes guardadas (${todasLasFotos.length})`
            };
            subFiltro.textContent = etiquetasModo[_modoFiltroFotosPrecarton] || "";
        }

        if (fotosFiltradas.length === 0) {
            cont.innerHTML = `
                <div style="grid-column: 1 / -1; padding: 10px; text-align: center; font-size: 0.78rem; color: var(--text-muted); border: 1px dashed var(--border); border-radius: 8px;">
                    No hay imágenes guardadas para <b>${escapeHTML(empActual)}</b> en <b>${escapeHTML(mesLabel)} ${escapeHTML(anioActual)}</b>.
                    <button type="button" class="btn-outline" data-action="show-all-fotos" style="margin-left:8px; min-height:28px !important; padding:2px 8px !important; font-size:0.72rem !important;">Ver todas (${todasLasFotos.length})</button>
                </div>
            `;
            const showAllBtn = cont.querySelector('[data-action="show-all-fotos"]');
            if (showAllBtn) {
                showAllBtn.addEventListener('click', () => {
                    cambiarModoFiltroFotosPrecarton('todas');
                    const selFiltro = document.getElementById('filtroModoGaleriaFotos');
                    if (selFiltro) selFiltro.value = 'todas';
                });
            }
            return;
        }

        cont.innerHTML = fotosFiltradas.map(f => {
            const badgeMesAnio = (f.mesNombre && f.anio) ? `${f.mesNombre} ${f.anio}` : f.fechaCaptura;
            const safeImgSrc = (!Utils.isSafeImageDataUrl || Utils.isSafeImageDataUrl(f.dataUrl)) ? f.dataUrl : '';
            const safeId = escapeHTML(f.id);
            return `
            <div class="captura-item-card">
                <img src="${escapeHTML(safeImgSrc)}" alt="${escapeHTML(f.nombre)}" title="Toque para abrir en pantalla completa" data-action="open-foto" data-foto-id="${safeId}">
                <div class="captura-item-meta">
                    <strong>${escapeHTML(f.nombre)}</strong>
                    <span class="font-muted-sub">${escapeHTML(f.empresa || '')} • ${escapeHTML(badgeMesAnio)}</span>
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-top:2px;">
                        <button type="button" class="btn-primary" style="min-height:28px !important; padding:2px 6px !important; font-size:0.68rem !important;" data-action="open-foto" data-foto-id="${safeId}">🔍 Ampliar</button>
                        <button type="button" class="btn-danger" style="min-height:28px !important; padding:2px 6px !important; font-size:0.68rem !important;" data-action="delete-foto" data-foto-id="${safeId}">🗑️ Borrar</button>
                    </div>
                </div>
            </div>
            `;
        }).join("");

        cont.querySelectorAll('[data-action="open-foto"]').forEach(el => {
            el.addEventListener('click', () => {
                abrirVisorImagenPrecartonCompleta(el.dataset.fotoId || '');
            });
        });
        cont.querySelectorAll('[data-action="delete-foto"]').forEach(el => {
            el.addEventListener('click', () => {
                eliminarFotoPrecartonGuardada(el.dataset.fotoId || '');
            });
        });
    }

    function persistirPlanillaActual(silent = false) {
        const empresa = document.getElementById("selEmpresa") ? document.getElementById("selEmpresa").value : "";
        const mes = document.getElementById("selMes") ? parseInt(document.getElementById("selMes").value, 10) : 0;
        const anio = document.getElementById("selAnio") ? parseInt(document.getElementById("selAnio").value, 10) : new Date().getFullYear();
        if (!empresa || !empresas[empresa]) return { empresa: "", mes, anio, count: 0, titularCount: 0, precartonOtrosCount: 0 };

        const clave = clavePlanilla(empresa, mes, anio);
        const datosPreservar = {};

        let eventos = safeParse("eventos", []);
        let precartonRegistros = Storage.loadPrecartonRegistros ? Storage.loadPrecartonRegistros() : safeParse("precarton_registros", []);
        const mesStr = (mes + 1).toString().padStart(2, '0');
        const prefijoFecha = `${anio}-${mesStr}-`;

        // Limpiar registros previos de este mes y empresa tanto en eventos propios como en solapa PRECARTON
        eventos = (Array.isArray(eventos) ? eventos : []).filter(ev => {
            const enEsteMes = ev.start && String(ev.start).startsWith(prefijoFecha);
            const deEstaEmpresa = ev.extendedProps && ev.extendedProps.empresa === empresa;
            return !(enEsteMes && deEstaEmpresa);
        });

        precartonRegistros = (Array.isArray(precartonRegistros) ? precartonRegistros : []).filter(rec => {
            const enEsteMes = rec.fecha && String(rec.fecha).startsWith(prefijoFecha);
            const deEstaEmpresa = String(rec.empresa || "") === empresa;
            return !(enEsteMes && deEstaEmpresa);
        });

        const empData = empresas[empresa] || {};
        const selects = document.querySelectorAll(".planilla-table select[data-key]");
        let assignedCount = 0;
        let titularCount = 0;
        let precartonOtrosCount = 0;

        selects.forEach(sel => {
            const valor = sel.value;
            if (valor) {
                datosPreservar[sel.dataset.key] = valor;
                assignedCount++;

                if (valor !== "Feriado") {
                    const [diaStr, turnoIdx] = sel.dataset.key.split("_");
                    const diaNum = parseInt(diaStr, 10);
                    const fechaIso = `${prefijoFecha}${diaStr.padStart(2, '0')}`;
                    const turnosEmpresa = empData.turnos || [];
                    const turnoStr = turnosEmpresa[parseInt(turnoIdx, 10)];

                    if (turnoStr) {
                        if (esPoliciaTitularDeCuenta(valor)) {
                            // Policía Titular de la cuenta activa -> se guarda en solapa `servicios` (`eventos`) con costo y color propio
                            const infoCosto = Calculator.calcularCostoTurno(turnoStr, fechaIso, empData, config);
                            const nuevoEv = {
                                title: `${valor}\n${empresa} (${formatearTurno(turnoStr)})`,
                                start: fechaIso,
                                allDay: true,
                                backgroundColor: Utils.ensureDistinctEventColor ? Utils.ensureDistinctEventColor(coloresPolicia[valor], valor) : '#0d9488',
                                borderColor: Utils.getEmpresaColor ? Utils.getEmpresaColor(empresa) : 'transparent',
                                extendedProps: {
                                    policia: valor,
                                    empresa: empresa,
                                    turno: turnoStr,
                                    cat: infoCosto.cat,
                                    cost: infoCosto.cost,
                                    h: infoCosto.h,
                                    vh: infoCosto.vh,
                                    detail: infoCosto.detail
                                }
                            };
                            eventos.push(nuevoEv);
                            titularCount++;
                        } else {
                            // Compañero NO titular -> se guarda en solapa `PRECARTON` (Dia, Fecha, Empresa, Policia, Turno)
                            // y se visualizará en el Calendario en color gris claro sin alterar costos/KPIs del titular
                            const fechaObj = new Date(anio, mes, diaNum);
                            const diaNombre = DIAS[fechaObj.getDay()] || "";
                            precartonRegistros.push({
                                dia: diaNombre,
                                fecha: fechaIso,
                                empresa: empresa,
                                policia: valor,
                                turno: turnoStr
                            });
                            precartonOtrosCount++;
                        }
                    }
                }
            }
        });

        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(clave, JSON.stringify(datosPreservar));
        }
        Storage.saveEventos(eventos);
        if (Storage.savePrecartonRegistros) {
            Storage.savePrecartonRegistros(precartonRegistros);
        }
        // Sincronizar a Google Sheets solo cuando se ingresa/modifica un dato (con debounce en edición rápida)
        if (CloudSync && typeof CloudSync.sincronizarPrecartonCloud === 'function') {
            if (_precartonCloudSyncTimer) clearTimeout(_precartonCloudSyncTimer);
            if (silent) {
                const snapshotPrecarton = [...precartonRegistros];
                _precartonCloudSyncTimer = setTimeout(() => {
                    CloudSync.sincronizarPrecartonCloud(snapshotPrecarton);
                }, 1500);
            } else {
                CloudSync.sincronizarPrecartonCloud(precartonRegistros);
            }
        }
        actualizarBarraPrecartonesMes();

        if (!silent) {
            mostrarNotificacion(
                `Precartón de ${empresa} guardado (${titularCount} propios + ${precartonOtrosCount} compañeros en PRECARTON/Calendario gris)`,
                "var(--secondary)"
            );
        }
        return { empresa, mes, anio, count: assignedCount, titularCount, precartonOtrosCount };
    }

    function guardarPlanilla() {
        persistirPlanillaActual(false);
    }

    function guardarYCargarNuevoPrecarton() {
        const res = persistirPlanillaActual(true);
        const listaEmpresas = Object.keys(empresas);
        if (listaEmpresas.length <= 1) {
            mostrarNotificacion(`Precartón de ${res.empresa} guardado`, "var(--secondary)");
            return;
        }

        const idxActual = listaEmpresas.indexOf(res.empresa);
        const idxSiguiente = (idxActual + 1) % listaEmpresas.length;
        const siguienteEmpresa = listaEmpresas[idxSiguiente];

        const selEmp = document.getElementById("selEmpresa");
        if (selEmp) {
            selEmp.value = siguienteEmpresa;
            generarPlanilla();
            mostrarNotificacion(`✅ ${res.empresa} guardado. Listo para cargar nuevo Precartón: ${siguienteEmpresa}`, "var(--primary)");
        }
    }

    /**
     * Formatea el encabezado de turno para el PDF oficial de Precartón en mayúsculas cortas
     * (ej. "07-15" -> "07HS A 15HS", "07:00hs a 15:00hs" -> "07HS A 15HS").
     * @param {string} turnoRaw
     * @returns {string}
     */
    function formatTurnoPdfHeader(turnoRaw) {
        const norm = (Utils.normalizeTurnoValue ? Utils.normalizeTurnoValue(turnoRaw) : String(turnoRaw || "")).trim();
        const m = norm.match(/(\d{1,2})(?::(\d{2}))?\s*(?:hs|h)?\s*(?:-|a|hasta)\s*(\d{1,2})(?::(\d{2}))?/i);
        if (m) {
            const h1 = m[1].padStart(2, '0');
            const min1 = (m[2] && m[2] !== '00') ? `:${m[2]}` : '';
            const h2 = m[3].padStart(2, '0');
            const min2 = (m[4] && m[4] !== '00') ? `:${m[4]}` : '';
            return `${h1}${min1}HS A ${h2}${min2}HS`;
        }
        return String(formatearTurno(norm) || norm || "").toUpperCase();
    }

    /**
     * Construye las 3 líneas estructuradas del bloque crema de metadatos del Precartón PDF,
     * marcando etiquetas en negrita y subrayado exactamente como el modelo institucional.
     * @param {Object} emp
     * @param {string} mesNombre
     * @param {string|number} anio
     * @returns {{line1: Array, line2: Array, line3: Array}}
     */
    function buildPrecartonPdfMetaSegments(emp, mesNombre, anio) {
        const safeEmp = emp || {};
        const line1 = [
            { text: "Período:", bold: true, underline: true },
            { text: ` ${mesNombre || ""} ${anio || ""}   |   `, bold: false, underline: false },
            { text: `Cat. Lun-Vie: ${safeEmp.catSemana || 'A'}`, bold: true, underline: false },
            { text: "   |   ", bold: false, underline: false },
            { text: `Cat. Sáb-Dom: ${safeEmp.catFinde || 'AP'}`, bold: true, underline: false }
        ];

        const line2Fields = [];
        if (safeEmp.nroServicio) line2Fields.push({ label: "N° Serv:", val: String(safeEmp.nroServicio).trim() });
        if (safeEmp.domicilio) line2Fields.push({ label: "Domicilio:", val: String(safeEmp.domicilio).trim() });
        if (safeEmp.barrio) line2Fields.push({ label: "Barrio:", val: String(safeEmp.barrio).trim() });
        if (safeEmp.telefono) line2Fields.push({ label: "Tel:", val: String(safeEmp.telefono).trim() });

        const line2 = [];
        line2Fields.forEach((f, idx) => {
            if (idx > 0) line2.push({ text: "   |   ", bold: false, underline: false });
            line2.push({ text: f.label, bold: true, underline: true });
            line2.push({ text: ` ${f.val}`, bold: false, underline: false });
        });

        const line3Fields = [];
        if (safeEmp.referente) {
            const refVal = safeEmp.telReferente
                ? `${String(safeEmp.referente).trim()} (${String(safeEmp.telReferente).trim()})`
                : String(safeEmp.referente).trim();
            line3Fields.push({ label: "Referente:", val: refVal });
        }
        if (safeEmp.policiaEnc) {
            const polVal = safeEmp.telPoliciaEnc
                ? `${String(safeEmp.policiaEnc).trim()}  (${String(safeEmp.telPoliciaEnc).trim()})`
                : String(safeEmp.policiaEnc).trim();
            line3Fields.push({ label: "Policía Encargado:", val: polVal });
        }

        const line3 = [];
        line3Fields.forEach((f, idx) => {
            if (idx > 0) line3.push({ text: "   |   ", bold: false, underline: false });
            line3.push({ text: f.label, bold: true, underline: true });
            line3.push({ text: ` ${f.val}`, bold: false, underline: false });
        });

        return { line1, line2, line3 };
    }

    function drawStyledMetaLine(doc, segments, y, opts = {}) {
        if (!Array.isArray(segments) || segments.length === 0) return;
        const boxX = opts.boxX !== undefined ? opts.boxX : 6;
        const boxW = opts.boxW !== undefined ? opts.boxW : 198;
        const padX = opts.padX !== undefined ? opts.padX : 2.5;
        const align = opts.align || 'left';
        let fontSize = opts.fontSize || 7.8;
        const maxW = Math.max(boxW - padX * 2, 20);

        const measureTotalWidth = (sz) => {
            doc.setFontSize(sz);
            let sum = 0;
            segments.forEach(seg => {
                doc.setFont("helvetica", seg.bold ? "bold" : "normal");
                sum += doc.getTextWidth(String(seg.text || ""));
            });
            return sum;
        };

        let totalW = measureTotalWidth(fontSize);
        if (totalW > maxW && totalW > 0) {
            fontSize = Math.max(5.8, fontSize * (maxW / totalW));
            totalW = measureTotalWidth(fontSize);
        }

        let cursorX = align === 'center'
            ? boxX + Math.max(0, (boxW - totalW) / 2)
            : boxX + padX;

        doc.setTextColor(15, 23, 42);
        doc.setFontSize(fontSize);
        segments.forEach(seg => {
            const txt = String(seg.text || "");
            if (!txt) return;
            doc.setFont("helvetica", seg.bold ? "bold" : "normal");
            const w = doc.getTextWidth(txt);
            doc.text(txt, cursorX, y);
            if (seg.underline && txt.trim()) {
                doc.setDrawColor(0, 0, 0);
                doc.setLineWidth(0.22);
                doc.line(cursorX, y + 0.75, cursorX + w, y + 0.75);
            }
            cursorX += w;
        });
    }

    /**
     * Renderiza el PDF oficial del Precartón en una sola hoja A4 Vertical con el formato institucional
     * (marco negro exterior, banner superior negro, bloque crema con etiquetas subrayadas,
     * encabezado azul, columna Día/Fecha gris oscuro y grilla blanca de efectivos).
     * @param {Object} doc - Instancia jsPDF
     * @param {Object} params
     * @returns {{headRow: string[], metaSegments: Object, finalY: number}}
     */
    function renderPrecartonPdfDocument(doc, { empresa, emp, mesNombre, anio, turnos, bodyRows }) {
        const safeEmpName = String(empresa || "").trim().toUpperCase();
        const safeTurnos = Array.isArray(turnos) ? turnos : [];
        const safeRows = Array.isArray(bodyRows) ? bodyRows : [];

        const marginX = 6;
        const topY = 14;
        const frameW = 198;
        const bannerH = 10;
        const colDiaW = 13;
        const colFechaW = 21;

        // 1. Banner superior negro [0, 0, 0] con título blanco centrado
        doc.setFillColor(0, 0, 0);
        doc.rect(marginX, topY, frameW, bannerH, 'F');

        const titleText = `PRECARTÓN MENSUAL DE SERVICIOS ADICIONALES — ${safeEmpName}`;
        let titleFontSize = 12.5;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(titleFontSize);
        const maxTitleW = frameW - 6;
        const rawTitleW = doc.getTextWidth(titleText);
        if (rawTitleW > maxTitleW && rawTitleW > 0) {
            titleFontSize = Math.max(8.0, titleFontSize * (maxTitleW / rawTitleW));
            doc.setFontSize(titleFontSize);
        }
        doc.setTextColor(255, 255, 255);
        doc.text(titleText, marginX + frameW / 2, topY + 6.7, { align: 'center' });

        // 2. Bloque de metadatos crema/beige [236, 226, 198]
        const metaSegments = buildPrecartonPdfMetaSegments(emp, mesNombre, anio);
        const hasLine2 = metaSegments.line2.length > 0;
        const hasLine3 = metaSegments.line3.length > 0;
        const metaTopY = topY + bannerH;
        const metaH = 9.5 + (hasLine2 ? 7.5 : 0) + (hasLine3 ? 7.5 : 0);
        const metaBottomY = metaTopY + metaH;

        doc.setFillColor(236, 226, 198);
        doc.rect(marginX, metaTopY, frameW, metaH, 'F');

        drawStyledMetaLine(doc, metaSegments.line1, metaTopY + 5.2, {
            align: 'center',
            boxX: marginX,
            boxW: frameW,
            fontSize: 8.2
        });
        let nextMetaY = metaTopY + 12.7;
        if (hasLine2) {
            drawStyledMetaLine(doc, metaSegments.line2, nextMetaY, {
                align: 'left',
                boxX: marginX,
                boxW: frameW,
                padX: 2.5,
                fontSize: 7.7
            });
            nextMetaY += 7.5;
        }
        if (hasLine3) {
            drawStyledMetaLine(doc, metaSegments.line3, nextMetaY, {
                align: 'left',
                boxX: marginX,
                boxW: frameW,
                padX: 2.5,
                fontSize: 7.7
            });
        }

        // Separador horizontal negro grueso antes de la tabla
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.65);
        doc.line(marginX, metaBottomY, marginX + frameW, metaBottomY);

        // 3. Tabla principal con cabecera azul y columnas Día/Fecha gris oscuro
        const headRow = ['Día', 'Fecha', ...safeTurnos.map(t => formatTurnoPdfHeader(t))];
        const shiftCount = Math.max(safeTurnos.length, 1);
        const shiftColW = (frameW - colDiaW - colFechaW) / shiftCount;

        const columnStyles = {
            0: { cellWidth: colDiaW, fillColor: [110, 114, 120], textColor: [255, 255, 255], lineColor: [203, 213, 225] },
            1: { cellWidth: colFechaW, fillColor: [110, 114, 120], textColor: [255, 255, 255], lineColor: [203, 213, 225] }
        };
        for (let i = 0; i < safeTurnos.length; i++) {
            columnStyles[i + 2] = { cellWidth: shiftColW, fillColor: [255, 255, 255], textColor: [31, 41, 55] };
        }

        const targetRows = Math.max(safeRows.length, 1);
        const availForBody = Math.max(120, 297 - metaBottomY - 12 - 6.5);
        const minCellHeight = Math.min(6.4, Math.max(4.8, availForBody / targetRows));
        const bodyFontSize = safeTurnos.length >= 4 ? 7.0 : 8.0;

        let headBottomY = metaBottomY + 6.5;
        doc.autoTable({
            startY: metaBottomY,
            margin: { left: marginX, right: marginX, top: topY, bottom: 10 },
            tableWidth: frameW,
            head: [headRow],
            body: safeRows,
            theme: 'grid',
            styles: {
                fontSize: bodyFontSize,
                cellPadding: { top: 1.2, bottom: 1.2, left: 1.1, right: 1.1 },
                minCellHeight,
                valign: 'middle',
                halign: 'center',
                overflow: 'linebreak',
                lineColor: [156, 163, 175],
                lineWidth: 0.22
            },
            headStyles: {
                fillColor: [30, 96, 218],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: bodyFontSize,
                minCellHeight: 6.5,
                lineColor: [0, 0, 0],
                lineWidth: 0.25
            },
            columnStyles,
            didParseCell: (data) => {
                if (data.section === 'head') {
                    data.cell.styles.fillColor = [30, 96, 218];
                    data.cell.styles.textColor = [255, 255, 255];
                    data.cell.styles.lineColor = [0, 0, 0];
                    data.cell.styles.lineWidth = 0.25;
                }
            },
            didDrawCell: (data) => {
                if (data.section === 'head') {
                    headBottomY = Math.max(headBottomY, data.cell.y + data.cell.height);
                }
            }
        });

        const finalY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY : (metaBottomY + 20);

        // 4. Divisores negros internos y marco exterior negro grueso
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.6);
        doc.line(marginX, headBottomY, marginX + frameW, headBottomY);
        doc.line(marginX + colDiaW + colFechaW, headBottomY, marginX + colDiaW + colFechaW, finalY);

        doc.setLineWidth(0.7);
        doc.rect(marginX, topY, frameW, finalY - topY, 'S');

        return { headRow, metaSegments, finalY };
    }

    /**
     * Genera el PDF del Precartón SIEMPRE EN VERTICAL A4 ('portrait', 'a4')
     * exportando únicamente los días seleccionados en el filtro múltiple de días (o todos si no se filtró).
     */
    async function exportarPrecartonPDF() {
        try {
            persistirPlanillaActual(true);
            if (typeof window.jspdf === 'undefined' && Utils.loadScriptOnce) {
                mostrarNotificacion("Preparando generador PDF...", "var(--primary)");
                await Utils.loadScriptOnce('js/vendor/jspdf.umd.min.js');
                await Utils.loadScriptOnce('js/vendor/jspdf.plugin.autotable.min.js');
            }
            if (typeof window.jspdf === 'undefined') {
                mostrarNotificacion("La librería jsPDF no está disponible", "var(--danger)");
                return;
            }

            const empresa = document.getElementById("selEmpresa").value;
            const mes = parseInt(document.getElementById("selMes").value, 10);
            const anio = parseInt(document.getElementById("selAnio").value, 10);
            const emp = empresas[empresa] || {};
            const turnos = emp.turnos || [];
            const clave = clavePlanilla(empresa, mes, anio);
            const guardado = safeParse(clave, {});

            const { jsPDF } = window.jspdf;
            // Requerimiento estricto: PDF SIEMPRE en Vertical A4 ('portrait', format: 'a4')
            const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

            const bodyRows = [];
            const diasEnMes = new Date(anio, mes + 1, 0).getDate();
            const mesStr = (mes + 1).toString().padStart(2, '0');

            for (let dia = 1; dia <= diasEnMes; dia++) {
                // Filtrar por los días seleccionados por el usuario
                if (!isDiaIncluidoEnExportacion(dia)) continue;

                const fecha = new Date(anio, mes, dia);
                const diaSemana = fecha.getDay();
                const rowCells = [DIAS[diaSemana], `${dia.toString().padStart(2, '0')}/${mesStr}/${anio}`];

                turnos.forEach((_, idx) => {
                    const cellKey = `${dia}_${idx}`;
                    const selEl = document.querySelector(`.planilla-table select[data-key="${cellKey}"]`);
                    const val = selEl ? selEl.value : (guardado[cellKey] || "");
                    rowCells.push(val ? obtenerEtiquetaCompletaPolicia(val) : "—");
                });
                bodyRows.push(rowCells);
            }

            const { headRow, metaSegments } = renderPrecartonPdfDocument(doc, {
                empresa,
                emp,
                mesNombre: MESES[mes],
                anio,
                turnos,
                bodyRows
            });

            const safeEmpFile = empresa.replace(/[^a-zA-Z0-9_-]/g, '_');
            const fileName = `Precarton_${safeEmpFile}_${MESES[mes]}_${anio}.pdf`;
            _ultimoPdfDoc = doc;
            _ultimoPdfFileName = fileName;

            const ctx = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isNativeAPK: false, isMobileViewport: false };
            let ubicacionGuardado = "Descargas";

            if (ctx.isNativeAPK || ctx.isMobileViewport) {
                const apkRes = await PlatformAPK.savePdfFileAPK(doc, fileName);
                _ultimoPdfNativeUri = apkRes.uri || "";
                ubicacionGuardado = apkRes.directory || "Documentos / Descargas Android";
            } else {
                const pcRes = await PlatformPC.savePdfFilePC(doc, fileName);
                if (_ultimoPdfBlobUrl) URL.revokeObjectURL(_ultimoPdfBlobUrl);
                _ultimoPdfBlobUrl = pcRes.blobUrl;
                ubicacionGuardado = pcRes.path;
            }

            abrirVisorPDFAutomatico({
                fileName,
                empresa,
                periodo: `${MESES[mes]} ${anio} (${bodyRows.length} días incluidos — Formato Vertical A4)`,
                ubicacionGuardado,
                metaSegments,
                headRow,
                bodyRows,
                blobUrl: _ultimoPdfBlobUrl
            });

            mostrarNotificacion(`PDF Vertical A4 guardado en ${ubicacionGuardado}`, "var(--secondary)");
        } catch (err) {
            console.error("Error generando PDF de Precartón:", err);
            mostrarNotificacion("Error al generar el PDF del Precartón", "var(--danger)");
        }
    }

    function renderMetaSegmentsHtml(segments) {
        return (Array.isArray(segments) ? segments : []).map(seg => {
            const safeTxt = escapeHTML(String(seg.text || ""));
            if (seg.bold && seg.underline) return `<b><u>${safeTxt}</u></b>`;
            if (seg.bold) return `<b>${safeTxt}</b>`;
            return safeTxt;
        }).join("");
    }

    function abrirVisorPDFAutomatico({ fileName, empresa, periodo, ubicacionGuardado, metaSegments, headRow, bodyRows, blobUrl }) {
        const modal = document.getElementById("modalVisorPDFPrecarton");
        const titulo = document.getElementById("tituloVisorPDF");
        const subtitulo = document.getElementById("subtituloVisorPDF");
        const cuerpo = document.getElementById("cuerpoVisorPDFPrecarton");
        if (!modal || !cuerpo) return;

        if (titulo) titulo.textContent = `📄 ${fileName}`;
        if (subtitulo) subtitulo.textContent = `✅ Guardado en: ${ubicacionGuardado || 'Descargas'} (Vertical A4)`;

        const platform = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isMobileViewport: true };
        const segs = metaSegments || { line1: [], line2: [], line3: [] };

        let tableHtml = `
            <div style="background:#fff; max-width:210mm; margin:0 auto; border:2px solid #000000; box-shadow:0 2px 10px rgba(0,0,0,0.18); font-family:Helvetica,Arial,sans-serif; overflow:hidden;">
                <div style="background:#000000; color:#ffffff; padding:8px 10px; text-align:center;">
                    <h4 style="margin:0; font-size:0.88rem; letter-spacing:0.3px; font-weight:700; text-transform:uppercase;">PRECARTÓN MENSUAL DE SERVICIOS ADICIONALES — ${escapeHTML(empresa)}</h4>
                </div>
                <div style="background:#ece2c6; color:#0f172a; padding:7px 8px; border-bottom:2px solid #000000; font-size:0.68rem; line-height:1.55;">
                    <div style="text-align:center;">${renderMetaSegmentsHtml(segs.line1)}</div>
                    ${segs.line2 && segs.line2.length ? `<div style="margin-top:2px;">${renderMetaSegmentsHtml(segs.line2)}</div>` : ''}
                    ${segs.line3 && segs.line3.length ? `<div style="margin-top:2px;">${renderMetaSegmentsHtml(segs.line3)}</div>` : ''}
                </div>
                <div style="overflow-x:auto;">
                    <table style="width:100%; border-collapse:collapse; font-size:0.68rem; text-align:center;">
                        <thead>
                            <tr>
                                ${headRow.map(h => `<th style="background:#1e60da; color:#ffffff; padding:5px 4px; border:1px solid #000000; border-bottom:2px solid #000000; font-weight:700;">${escapeHTML(h)}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                            ${bodyRows.map((r) => `
                                <tr>
                                    ${r.map((cell, cIdx) => {
                                        if (cIdx === 0 || cIdx === 1) {
                                            const rightBorder = cIdx === 1 ? 'border-right:2px solid #000000;' : 'border-right:1px solid #cbd5e1;';
                                            return `<td style="background:#6e7278; color:#ffffff; padding:4px 3px; border-bottom:1px solid #cbd5e1; ${rightBorder} font-weight:500; white-space:nowrap;">${escapeHTML(cell)}</td>`;
                                        }
                                        return `<td style="background:#ffffff; color:#1f2937; padding:4px 4px; border:1px solid #9ca3af; font-weight:${cell !== '—' ? '500' : '400'};">${escapeHTML(cell)}</td>`;
                                    }).join('')}
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        if (!platform.isMobileViewport && blobUrl) {
            tableHtml = `
                <iframe src="${escapeHTML(blobUrl)}" style="width:100%; height:440px; border:1px solid #cbd5e1; border-radius:6px; margin-bottom:12px;" title="Visor PDF Vertical A4"></iframe>
            ` + tableHtml;
        }

        cuerpo.innerHTML = tableHtml;
        modal.style.display = "flex";
    }

    function cerrarVisorPDFPrecarton() {
        const modal = document.getElementById("modalVisorPDFPrecarton");
        if (modal) modal.style.display = "none";
    }

    async function compartirUltimoPDFPrecarton() {
        if (!_ultimoPdfDoc) {
            return mostrarNotificacion("Primero genere el PDF", "var(--warning)");
        }
        try {
            const ctx = Utils.detectPlatformContext ? Utils.detectPlatformContext() : { isNativeAPK: false, isMobileViewport: false };
            if (ctx.isNativeAPK || ctx.isMobileViewport) {
                const ok = await PlatformAPK.sharePdfFileAPK(_ultimoPdfDoc, _ultimoPdfFileName, _ultimoPdfNativeUri);
                if (ok) {
                    mostrarNotificacion("Menú nativo de Android abierto para compartir/guardar PDF", "var(--secondary)");
                } else {
                    mostrarNotificacion("PDF guardado en Documentos / Descargas del dispositivo", "var(--secondary)");
                }
            } else {
                await PlatformPC.sharePdfFilePC(_ultimoPdfDoc, _ultimoPdfFileName, _ultimoPdfBlobUrl);
                mostrarNotificacion("PDF abierto en Windows PC", "var(--secondary)");
            }
        } catch (err) {
            if (err && (err.name === 'AbortError' || String(err.message || '').includes('canceled'))) return;
            console.error("Error compartiendo PDF:", err);
            mostrarNotificacion("El PDF ya se encuentra guardado en su dispositivo", "var(--secondary)");
        }
    }

    function init() {
        if (typeof document === 'undefined') return;
        if (Utils.applyTheme && Utils.getSavedTheme) {
            Utils.applyTheme(Utils.getSavedTheme());
        }
        if (Utils.applySplashCoverIconTheme) {
            Utils.applySplashCoverIconTheme(Utils.getSavedSplashCover ? Utils.getSavedSplashCover() : 'portada_1');
        }
        const hoy = new Date();
        const selMes = document.getElementById("selMes");
        const selAnio = document.getElementById("selAnio");
        if (selMes) selMes.value = hoy.getMonth();
        if (selAnio) selAnio.value = hoy.getFullYear();
        initEmpresas();
        renderizarGaleriaFotosPrecarton();
        if (Object.keys(empresas).length > 0) {
            generarPlanilla();
        } else {
            const sub = document.getElementById("subtitulo");
            if (sub) sub.textContent = "No hay empresas registradas en el sistema.";
        }
    }

    if (typeof window !== 'undefined') {
        window.generarPlanilla = generarPlanilla;
        window.guardarPlanilla = guardarPlanilla;
        window.guardarYCargarNuevoPrecarton = guardarYCargarNuevoPrecarton;
        window.exportarPrecartonPDF = exportarPrecartonPDF;
        window.cerrarVisorPDFPrecarton = cerrarVisorPDFPrecarton;
        window.compartirUltimoPDFPrecarton = compartirUltimoPDFPrecarton;
        window.seleccionarEmpresaRapido = seleccionarEmpresaRapido;
        window.onCambioSelect = onCambioSelect;
        window.togglePanelSelectorDias = togglePanelSelectorDias;
        window.seleccionarTodosLosDiasPrecarton = seleccionarTodosLosDiasPrecarton;
        window.limpiarSeleccionDiasPrecarton = limpiarSeleccionDiasPrecarton;
        window.abrirModalCapturaFotoPrecarton = abrirModalCapturaFotoPrecarton;
        window.procesarImagenPrecartonSeleccionada = procesarImagenPrecartonSeleccionada;
        window.cerrarModalFotoPrecarton = cerrarModalFotoPrecarton;
        window.guardarFotoPrecartonConNombre = guardarFotoPrecartonConNombre;
        window.eliminarFotoPrecartonGuardada = eliminarFotoPrecartonGuardada;
        window.cambiarModoFiltroFotosPrecarton = cambiarModoFiltroFotosPrecarton;
        window.abrirVisorImagenPrecartonCompleta = abrirVisorImagenPrecartonCompleta;
        window.cerrarVisorImagenPrecartonCompleta = cerrarVisorImagenPrecartonCompleta;
        document.addEventListener('DOMContentLoaded', init);
    }

    return {
        clavePlanilla,
        obtenerPoliciaTitularCuenta,
        esPoliciaTitularDeCuenta,
        obtenerEtiquetaCompletaPolicia,
        generarSelect,
        generarPlanilla,
        guardarPlanilla,
        guardarYCargarNuevoPrecarton,
        exportarPrecartonPDF,
        formatTurnoPdfHeader,
        buildPrecartonPdfMetaSegments,
        renderPrecartonPdfDocument,
        cerrarVisorPDFPrecarton,
        isDiaIncluidoEnExportacion,
        toggleDiaSeleccionadoPrecarton,
        filterSavedPrecartonPhotos,
        abrirVisorImagenPrecartonCompleta,
        cerrarVisorImagenPrecartonCompleta
    };
}));
