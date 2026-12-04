/**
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
    return {
    "appName": "Alfas",
    "appVersion": "2.2.0",
    "gitRevision": 47,
    "gitCommit": "7f19923",
    "gitDate": "2026-12-04",
    "displayVersion": "v2.2.0 • Git Rev. #47 (7f19923) — 2026-12-04"
};
}));
