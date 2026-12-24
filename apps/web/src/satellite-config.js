// ArcGIS World Imagery (online display only). For production, use a licensed
// provider or the authenticated ArcGIS endpoint, and its required attribution.
export const ARCGIS_IMAGERY_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const ARCGIS_ATTRIBUTION = 'Powered by <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> | Esri, Vantor, Earthstar Geographics, and the GIS User Community';

export function satelliteConfig(env = {}, enableArcgis = false) {
    const url = (env.VITE_SATELLITE_TILE_URL || '').trim();
    const attribution = (env.VITE_SATELLITE_ATTRIBUTION || '').trim();
    if (/^(off|false|disabled)$/i.test(url) || env.VITE_SATELLITE_ENABLED === 'false') return null;
    if (url) {
        if (attribution) return { url, attribution };
        // Use the known attribution for the supplied World Imagery endpoint.
        if (url === ARCGIS_IMAGERY_URL) return { url, attribution: ARCGIS_ATTRIBUTION };
        return null; // Never display uncredited tiles from a custom provider.
    }
    return enableArcgis ? { url: ARCGIS_IMAGERY_URL, attribution: ARCGIS_ATTRIBUTION } : null;
}
