// Serves the monogram as /favicon.svg, built from the same geometry the
// favicon animation draws (src/scripts/monogram.ts).
import type { APIRoute } from "astro";
import { monogramSvg } from "../scripts/monogram";

export const GET: APIRoute = () =>
  new Response(monogramSvg(), { headers: { "Content-Type": "image/svg+xml" } });
