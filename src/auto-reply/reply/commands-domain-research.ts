import { spawnSubagentDirect } from "../../agents/subagent-spawn.js";
import { logVerbose } from "../../globals.js";
import { parseAgentSessionKey } from "../../sessions/session-key-utils.js";
import { normalizeOptionalString } from "../../shared/string-coerce.js";
import { resolveCommandSurfaceChannel, resolveChannelAccountId } from "./channel-context.js";
import {
  resolveRequesterSessionKey,
  resolveSpawnCommandThreadId,
  stopWithText,
} from "./commands-subagents/shared.js";
import type { CommandHandler } from "./commands-types.js";

export const COMMAND = "/domain-research";
const DEFAULT_SCOPE = "the next batch of viable US tourist towns and matching domains";

export function buildDomainResearchTask(scope: string): string {
  return [
    "Use the city-domain-research skill.",
    `Research ${scope}.`,
    "This is domain backlog expansion work for Netphase, not content-depth work.",
    "Write results into workspace/research/sites.json.",
    "Prefer available <townslug><stateabbrev>.com domains first, then .org fallback.",
    "Skip towns that are already researched or already represented in sites.json.",
    "Work in the background and send back a concise summary of the best opportunities when done.",
  ].join(" ");
}

export const handleDomainResearchCommand: CommandHandler = async (params, allowTextCommands) => {
  if (!allowTextCommands) {
    return null;
  }

  const normalized = params.command.commandBodyNormalized;
  if (!normalized.startsWith(COMMAND)) {
    return null;
  }

  if (!params.command.isAuthorizedSender) {
    logVerbose(
      `Ignoring ${COMMAND} from unauthorized sender: ${params.command.senderId || "<unknown>"}`,
    );
    return { shouldContinue: false };
  }

  const rest = normalized.slice(COMMAND.length).trim();
  const restTokens = rest.split(/\s+/).filter(Boolean);
  const scopeParts: string[] = [];
  let model: string | undefined;
  let thinking: string | undefined;
  for (let i = 0; i < restTokens.length; i++) {
    if (restTokens[i] === "--model" && i + 1 < restTokens.length) {
      i += 1;
      model = restTokens[i];
    } else if (restTokens[i] === "--thinking" && i + 1 < restTokens.length) {
      i += 1;
      thinking = restTokens[i];
    } else {
      scopeParts.push(restTokens[i]);
    }
  }

  const scope = scopeParts.join(" ").trim() || DEFAULT_SCOPE;
  const requesterKey = resolveRequesterSessionKey(params, {
    preferCommandTarget: true,
  });
  if (!requesterKey) {
    return stopWithText("⚠️ Missing session key.");
  }

  const requesterSessionEntry = params.sessionStore?.[requesterKey] ?? params.sessionEntry;
  const parsedRequester = parseAgentSessionKey(requesterKey);
  const agentId = parsedRequester?.agentId ?? params.agentId ?? "main";
  const commandTo = normalizeOptionalString(params.command.to) ?? "";
  const originatingTo = normalizeOptionalString(params.ctx.OriginatingTo) ?? "";
  const fallbackTo = normalizeOptionalString(params.ctx.To) ?? "";
  const normalizedTo = originatingTo || commandTo || fallbackTo || undefined;
  const replyThreadId = resolveSpawnCommandThreadId(params);
  const replyToId = !params.ctx.MessageThreadId
    ? normalizeOptionalString(params.ctx.MessageSidFull ?? params.ctx.MessageSid)
    : undefined;

  const result = await spawnSubagentDirect(
    {
      task: buildDomainResearchTask(scope),
      agentId,
      model,
      thinking,
      mode: "run",
      cleanup: "keep",
      expectsCompletionMessage: true,
    },
    {
      agentSessionKey: requesterKey,
      agentChannel: resolveCommandSurfaceChannel(params) || undefined,
      agentAccountId: resolveChannelAccountId(params) || undefined,
      agentTo: normalizedTo,
      agentThreadId: replyThreadId,
      agentGroupId: requesterSessionEntry?.groupId ?? null,
      agentGroupChannel: requesterSessionEntry?.groupChannel ?? null,
      agentGroupSpace: requesterSessionEntry?.space ?? null,
    },
  );

  if (result.status === "accepted") {
    return {
      shouldContinue: false,
      reply: {
        text: `Started background domain research for ${scope} (session ${result.childSessionKey}, run ${result.runId?.slice(0, 8)}).`,
        ...(replyToId ? { replyToId } : {}),
      },
    };
  }

  return stopWithText(`Domain research failed: ${result.error ?? result.status}`);
};
