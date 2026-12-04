/**
 * @file build-apk-assets.js
 * @description Script de preparación de activos estáticos en el directorio `www/` requerido por Capacitor para empaquetar el APK de Android.
 * Genera además `js/utils/buildInfo.js` con la versión real de cambios en Git (revisión, hash y fecha) para mostrar en "Acerca de Alfas".
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const WWW_DIR = path.join(ROOT_DIR, 'www');
const BUILD_INFO_REL = 'js/utils/buildInfo.js';

const FILES_TO_COPY = [
    'index.html',
    'Configuraciones.html',
    'Precarton_Adcionales.html',
    'manifest.webmanifest',
    'sw.js',
    'css/styles.css',
    'img/portada_1.jpg',
    'img/portada_2.jpg',
    'img/portada_03.jpg',
    'img/portada_04.jpg',
    'img/temas_iconos_portadas.jpg',
    'img/icons/p1_icon_1.png',
    'img/icons/p1_icon_2.png',
    'img/icons/p1_icon_3.png',
    'img/icons/p1_icon_4.png',
    'img/icons/p1_icon_5.png',
    'img/icons/p2_icon_1.png',
    'img/icons/p2_icon_2.png',
    'img/icons/p2_icon_3.png',
    'img/icons/p2_icon_4.png',
    'img/icons/p2_icon_5.png',
    'img/icons/p3_icon_1.png',
    'img/icons/p3_icon_2.png',
    'img/icons/p3_icon_3.png',
    'img/icons/p3_icon_4.png',
    'img/icons/p3_icon_5.png',
    'img/icons/p4_icon_1.png',
    'img/icons/p4_icon_2.png',
    'img/icons/p4_icon_3.png',
    'img/icons/p4_icon_4.png',
    'img/icons/p4_icon_5.png',
    'js/scripts.js',
    'js/configuraciones.js',
    'js/precarton.js',
    'js/vendor/fullcalendar.min.js',
    'js/vendor/fullcalendar-es.min.js',
    'js/vendor/chart.umd.min.js',
    'js/vendor/html2canvas.min.js',
    'js/vendor/jspdf.umd.min.js',
    'js/vendor/jspdf.plugin.autotable.min.js',
    'js/utils/helpers.js',
    BUILD_INFO_REL,
    'js/services/calculator.js',
    'js/services/database.js',
    'js/services/storage.js',
    'js/services/cloudSync.js',
    'js/services/exporter.js',
    'js/services/platformPc.js',
    'js/services/platformApk.js',
    'js/services/notifications.js',
    'bdd/schema.sql',
    'bdd/GoogleAppsScript_AutoSheet.gs'
];

function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

function safeGitExec(cmd, fallback = '') {
    try {
        return execSync(cmd, { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || fallback;
    } catch (_) {
        return fallback;
    }
}

function generateBuildInfoFile() {
    let appVersion = '2.2.0';
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
        if (pkg && pkg.version) appVersion = String(pkg.version);
    } catch (_) {}

    const gitRevisionStr = safeGitExec('git rev-list --count HEAD', '1');
    const gitRevision = parseInt(gitRevisionStr, 10) || 1;
    const gitCommit = safeGitExec('git rev-parse --short HEAD', 'local');
    const gitDate = safeGitExec('git log -1 --format=%cd --date=short', new Date().toISOString().slice(0, 10));
    const displayVersion = `v${appVersion} • Git Rev. #${gitRevision} (${gitCommit}) — ${gitDate}`;

    const infoObj = {
        appName: 'Alfas',
        appVersion,
        gitRevision,
        gitCommit,
        gitDate,
        displayVersion
    };

    const fileContent = `/**
 * @file buildInfo.js
 * @description Metadatos de versión generados automáticamente desde Git en cada compilación.
 */
(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = factory();
    } else {
        root.AlfaBuildInfo = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    return ${JSON.stringify(infoObj, null, 4)};
}));
`;

    const dest = path.join(ROOT_DIR, BUILD_INFO_REL);
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, fileContent, 'utf8');
    console.log(`[OK] Versión Git generada: ${displayVersion}`);
    return infoObj;
}

function buildWebDir() {
    console.log('=== PREPARANDO BUNDLE WEB (www/) PARA CAPACITOR ANDROID APK ===');
    generateBuildInfoFile();
    ensureDir(WWW_DIR);

    let copiedCount = 0;
    FILES_TO_COPY.forEach(relPath => {
        const srcPath = path.join(ROOT_DIR, relPath);
        const destPath = path.join(WWW_DIR, relPath);
        if (fs.existsSync(srcPath)) {
            ensureDir(path.dirname(destPath));
            fs.copyFileSync(srcPath, destPath);
            copiedCount++;
            console.log(`[OK] Copiado: ${relPath} -> www/${relPath}`);
        } else {
            console.warn(`[WARN] Archivo no encontrado: ${relPath}`);
        }
    });

    console.log(`=== BUNDLE COMPLETADO: ${copiedCount} archivos listos en www/ ===`);
}

if (require.main === module) {
    buildWebDir();
}

module.exports = { buildWebDir, generateBuildInfoFile };
