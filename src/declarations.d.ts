/// <reference types="@electron-forge/plugin-vite/forge-vite-env" />
/// <reference types="vite/client" />
declare module '*.css';
declare module '*?inline' {
  const dataUrl: string;
  export default dataUrl;
}

interface Window {
  triphunter: import('./preload').Api;
}
