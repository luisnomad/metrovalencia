import { Hono } from "hono";
import { getAlertsSnapshot } from "../services/alerts.service";

const route = new Hono();

route.get("/", async (c) => {
  return c.json(await getAlertsSnapshot());
});

export default route;
