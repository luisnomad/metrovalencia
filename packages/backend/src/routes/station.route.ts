import { Hono } from "hono";
import { getStationDeparturesSnapshot } from "../services/realtime.service";

const route = new Hono();

route.get("/:stationId/departures", async (c) => {
  const stationId = c.req.param("stationId");
  const payload = await getStationDeparturesSnapshot(stationId);
  return c.json(payload);
});

export default route;
