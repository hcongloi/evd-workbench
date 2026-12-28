import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const configPath = path.join(root, 'config', 'route-config.json');

export function loadRouteConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    return { routes: {} };
  }
}

export function getRouteConfig(route) {
  const cfg = loadRouteConfig();
  const r = (cfg.routes && cfg.routes[route]) || {};
  return { effort: process.env.EFFORT || r.effort || undefined, rationale: r.rationale || '', configPath };
}

export { root as projectRoot, configPath as routeConfigPath };
