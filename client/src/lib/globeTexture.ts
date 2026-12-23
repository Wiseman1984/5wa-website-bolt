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

  // Fine latitude/longitude grid across the full globe.
  context.beginPath();
  path(geoGraticule10());
  context.strokeStyle = "rgba(14, 165, 233, 0.06)";
  context.lineWidth = 0.6 * scale;
  context.stroke();

  // Keep land dark so the vector country layer remains the only sharp boundary treatment.
  context.beginPath();
  path(countries);
  context.fillStyle = "#0b2238";
  context.fill();

  return canvas.toDataURL("image/png");
}
