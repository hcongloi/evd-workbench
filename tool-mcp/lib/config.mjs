import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const toolMcpDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repoRoot = path.resolve(toolMcpDir, '..');

export function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(toolMcpDir, relPath), 'utf8'));
}

export function writeEvidence(fileName, text) {
  const dir = path.join(toolMcpDir, 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  const body = String(text ?? '');
  fs.writeFileSync(path.join(dir, fileName), body.endsWith('\n') ? body : body + '\n');
  return path.join('tool-mcp/evidence', fileName);
}

export const configs = {
  permissions: readJson('config/permissions.json'),
  connectors: readJson('config/connectors.json'),
  profiles: readJson('config/tool-profiles.json'),
  modelPolicy: readJson('config/model-tool-policy.json'),
};

export function loadToolSchemas() {
  return readJson('schemas/tools.json').tools;
}

export function getToolMap() {
  return new Map(loadToolSchemas().map((t) => [t.name, t]));
}

export function getConnector(name) {
  const c = configs.connectors.connectors[name || configs.connectors.defaultConnector];
  if (!c) {
    throw new Error(
      `Unknown connector "${name}". Valid connectors: ${Object.keys(configs.connectors.connectors).join(', ')}.`,
    );
  }
  return { name: name || configs.connectors.defaultConnector, ...c };
}

export function resolveToolProfile(profileName) {
  if (!profileName) return null;
  const p = configs.profiles.profiles[profileName];
  if (!p) {
    throw new Error(`Unknown tool profile "${profileName}". Valid profiles: ${Object.keys(configs.profiles.profiles).join(', ')}.`);
  }
  return { name: profileName, ...p };
}

export function evaluateHostRule(toolName) {
  const rule = configs.permissions.rules.find((r) => r.tool === toolName);
  if (rule) return rule;
  return {
    tool: toolName,
    action: configs.permissions.defaultAction || 'deny',
    reason: 'Default deny: this tool is not explicitly listed in host permission rules.',
  };
}

export function loadData(name) {
  return readJson(`data/${name}.json`);
}

export function loadRequirementResource(id) {
  const candidates = fs.existsSync(path.join(repoRoot, 'docs', 'requirements'))
    ? fs.readdirSync(path.join(repoRoot, 'docs', 'requirements'))
    : [];
  const file = candidates.find((f) => f.startsWith(id));
  if (!file) return null;
  return fs.readFileSync(path.join(repoRoot, 'docs', 'requirements', file), 'utf8');
}
