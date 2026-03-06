import { Hono } from "hono";
import { getNetworkSnapshot } from "../services/gtfs.service";

const route = new Hono();

route.get("/", async (c) => {
  const network = await getNetworkSnapshot();
  return c.json({ lines: network.lines, stations: network.stations });
});

export default route;
