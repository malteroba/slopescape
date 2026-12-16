/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

interface Window {
    /** `rendering-style.json`, requested by `index.html` before the app's code has loaded; null if that request failed. */
    renderingStyleResponse?: Promise<Response | null>;
}
