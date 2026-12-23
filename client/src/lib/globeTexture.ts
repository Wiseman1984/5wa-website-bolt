import { geoEquirectangular, geoGraticule10, geoPath } from "d3-geo";

export function createPcbGlobeTexture(countries: any, width = 2048, height = 1024): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const scale = width / 2048;

  const context = canvas.getContext("2d");
  if (!context) return "";

  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2]);
  const path = geoPath(projection, context);

  // Deep-ocean vertical gradient gives the sphere depth instead of a flat fill.
  const oceanGradient = context.createLinearGradient(0, 0, 0, height);
  oceanGradient.addColorStop(0, "#030a18");
  oceanGradient.addColorStop(0.5, "#04101f");
  oceanGradient.addColorStop(1, "#02060f");
  context.fillStyle = oceanGradient;
  context.fillRect(0, 0, width, height);

  // Keep the texture deliberately quiet. Country borders are rendered once by
  // the vector layer below, avoiding the soft double-edge caused by raster lines.
  context.beginPath();
  path(geoGraticule10());
  context.strokeStyle = "rgba(14, 165, 233, 0.025)";
  context.lineWidth = 0.45 * scale;
  context.stroke();

  context.beginPath();
  path(countries);
  context.fillStyle = "#0a2134";
  context.fill();

  return canvas.toDataURL("image/png");
}
