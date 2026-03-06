import { Hono } from "hono";
import { getWeatherSnapshot } from "../services/weather.service";

const route = new Hono();

route.get("/", async (c) => {
  return c.json(await getWeatherSnapshot());
});

export default route;
