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

  // Keep land dark so incident points and borders stay the brightest elements.
  context.beginPath();
  path(countries);
  context.fillStyle = "#081a2c";
  context.fill();

  // Draw every country border into the texture itself: WebGL line segments are
  // capped at ~1px, so borders painted here stay visible at any zoom level.
  context.beginPath();
  path(countries);
  context.strokeStyle = "rgba(103, 232, 249, 0.55)";
  context.lineWidth = 1.2 * scale;
  context.lineJoin = "round";
  context.stroke();

  return canvas.toDataURL("image/png");
}
