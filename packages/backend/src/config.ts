export const config = {
  fgvApiBaseUrl: process.env.FGV_API_BASE_URL ?? "https://www.metrovalencia.es/wp-admin/admin-ajax.php",
  fgvWpAction: "formularios_ajax",
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:5173",
  port: Number(process.env.PORT ?? 3001),
  aemetApiKey: process.env.AEMET_API_KEY ?? "",
  cacheMs: {
    network: 60 * 60 * 1000,
    realtime: 30 * 1000,
    station: 20 * 1000,
    alerts: 60 * 1000,
    weather: 15 * 60 * 1000,
  },
} as const;
