import { Hono } from "hono";
import appHandler from "./dist/app.mjs";

const app = new Hono();
app.route("/", appHandler);

export default app;
