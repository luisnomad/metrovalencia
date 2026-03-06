import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import networkRoute from "./routes/network.route";
import realtimeRoute from "./routes/realtime.route";
import stationRoute from "./routes/station.route";
import alertsRoute from "./routes/alerts.route";
import weatherRoute from "./routes/weather.route";
import { config } from "./config";

const app = new Hono();

app.use("*", cors({ origin: [config.frontendUrl], credentials: true }));

app.get("/health", (c) => {
  return c.json({
    status: "ok",
    service: "metrovlc-backend",
    time: new Date().toISOString(),
  });
});

app.route("/api/network", networkRoute);
app.route("/api/realtime", realtimeRoute);
app.route("/api/station", stationRoute);
app.route("/api/alerts", alertsRoute);
app.route("/api/weather", weatherRoute);

if (process.env.NODE_ENV !== "test") {
  serve({
    fetch: app.fetch,
    port: config.port,
  });
}

export default app;
