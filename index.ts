import { Hono } from "hono";
// @ts-expect-error generated during build
import appHandler from "./dist/app.mjs";

const app = new Hono();
app.route("/", appHandler);

export default app;
