import { Hono } from "hono";
import { getRealtimeSnapshot } from "../services/realtime.service";

const route = new Hono();

route.get("/", async (c) => {
  const stationIds = (c.req.query("stations") ?? "").split(",").filter(Boolean);
  const snapshot = await getRealtimeSnapshot(stationIds.length > 0 ? stationIds : []);
  return c.json(snapshot);
});

export default route;
