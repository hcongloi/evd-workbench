/* Model-request shaping for tool choice + strict tool use.
   Policy: default tool_choice auto (or none when no tools are needed);
   models that reject forced tool choice (e.g. Claude Opus 5.5 / Sonnet 5.5)
   may only receive auto or none, with strict tools enabled. */
import { configs, getToolMap, resolveToolProfile } from '../lib/config.mjs';

export function getModelPolicy(model) {
  const base = configs.modelPolicy.default;
  const override = configs.modelPolicy.models[model] || {};
  return { ...base, ...override, model };
}

export function toolsForProfile(profileName) {
  const all = [...getToolMap().values()];
  if (!profileName) return all;
  const profile = resolveToolProfile(profileName);
  const allowed = new Set(profile.tools);
  return all.filter((t) => allowed.has(t.name));
}

export function toModelTool(tool, strict) {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
    ...(strict ? { strict: true } : {}),
  };
}

export function validateToolChoice(model, toolChoice, tools) {
  const policy = getModelPolicy(model);
  const choiceType = toolChoice?.type;
  const allowedTypes = new Set(['auto', 'none']);
  if (policy.supportsForcedToolChoice) {
    allowedTypes.add('any');
    allowedTypes.add('tool');
  }
  if (!allowedTypes.has(choiceType)) {
    throw new Error(
      `FORCED_TOOL_CHOICE_UNSUPPORTED: Model "${model}" rejects tool_choice "${choiceType}". Policy: use tool_choice auto (or none when no tool is needed) with strict tool use. ${policy.reason || ''}`.trim(),
    );
  }
  if (choiceType === 'tool' && (!toolChoice.name || !tools.some((t) => t.name === toolChoice.name))) {
    throw new Error(
      `INVALID_TOOL_CHOICE: Named tool_choice "${toolChoice.name || ''}" is not in the exposed tool list.`,
    );
  }
  if ((choiceType === 'any' || choiceType === 'tool') && policy.supportsForcedToolChoice !== true) {
    throw new Error(`FORCED_TOOL_CHOICE_UNSUPPORTED: Model "${model}" does not support forced tool choice.`);
  }
  if (!tools.length && choiceType !== 'none') {
    throw new Error('INVALID_TOOL_CHOICE: No tools are exposed; tool_choice must be "none".');
  }
  return true;
}

/**
 * Build the model-facing request payload metadata for a tool turn.
 * - tools are mapped to model tool schema with strict tool use enabled
 * - tool_choice defaults to auto when tools exist, none when they do not
 * - optional preference can request forced choice only on supporting models
 */
export function buildModelRequest({ model, messages = [], profile = null, tools = null, toolChoicePreference = null }) {
  const policy = getModelPolicy(model);
  const resolvedTools = tools || toolsForProfile(profile);
  const toolDefs = resolvedTools.map((t) => toModelTool(t, policy.strictToolUse));
  const hasTools = toolDefs.length > 0;
  let toolChoice;
  if (toolChoicePreference) {
    toolChoice = typeof toolChoicePreference === 'string' ? { type: toolChoicePreference } : { ...toolChoicePreference };
  } else {
    toolChoice = { type: hasTools ? policy.toolChoiceWithTools : policy.toolChoiceWithoutTools };
  }
  validateToolChoice(model, toolChoice, resolvedTools);
  return {
    model,
    messages,
    ...(hasTools ? { tools: toolDefs } : {}),
    tool_choice: toolChoice,
    metadata: {
      strict_tool_use: Boolean(policy.strictToolUse),
      supports_forced_tool_choice: Boolean(policy.supportsForcedToolChoice),
      profile: profile || 'all',
      exposed_tool_names: resolvedTools.map((t) => t.name),
    },
  };
}
