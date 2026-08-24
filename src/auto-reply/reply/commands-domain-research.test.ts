import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpawnSubagentResult } from "../../agents/subagent-spawn.js";
import type { OpenClawConfig } from "../../config/config.js";
import {
  buildDomainResearchTask,
  handleDomainResearchCommand,
} from "./commands-domain-research.js";
import type { HandleCommandsParams } from "./commands-types.js";
import type { InlineDirectives } from "./directive-handling.js";

const spawnSubagentDirectMock = vi.hoisted(() => vi.fn());

vi.mock("../../agents/subagent-spawn.js", () => ({
  spawnSubagentDirect: (...args: unknown[]) => spawnSubagentDirectMock(...args),
  SUBAGENT_SPAWN_MODES: ["run", "session"],
}));

function acceptedResult(overrides?: Partial<SpawnSubagentResult>): SpawnSubagentResult {
  return {
    status: "accepted",
    childSessionKey: "agent:main:subagent:domain-research-uuid",
    runId: "run-site-1",
    ...overrides,
  };
}

const baseCfg = {
  session: { mainKey: "main", scope: "per-sender" },
} satisfies OpenClawConfig;

function buildParams(overrides?: {
  commandBodyNormalized?: string;
  isAuthorizedSender?: boolean;
  context?: Partial<HandleCommandsParams["ctx"]>;
}) {
  const directives: InlineDirectives = {
    cleaned: "",
    hasThinkDirective: false,
    hasVerboseDirective: false,
    hasFastDirective: false,
    hasReasoningDirective: false,
    hasTraceDirective: false,
    hasElevatedDirective: false,
    hasExecDirective: false,
    hasExecOptions: false,
    invalidExecHost: false,
    invalidExecSecurity: false,
    invalidExecAsk: false,
    invalidExecNode: false,
    hasStatusDirective: false,
    hasModelDirective: false,
    hasQueueDirective: false,
    queueReset: false,
    hasQueueOptions: false,
  };
  return {
    cfg: baseCfg,
    ctx: {
      OriginatingChannel: "slack",
      OriginatingTo: "channel:D123",
      AccountId: "default",
      MessageThreadId: "1710000000.000100",
      ...overrides?.context,
    },
    command: {
      surface: "slack",
      channel: "slack",
      ownerList: [],
      senderIsOwner: true,
      isAuthorizedSender: overrides?.isAuthorizedSender ?? true,
      rawBodyNormalized: overrides?.commandBodyNormalized ?? "/domain-research colorado ski towns",
      commandBodyNormalized:
        overrides?.commandBodyNormalized ?? "/domain-research colorado ski towns",
      to: "channel:D123",
    },
    directives,
    elevated: { enabled: false, allowed: false, failures: [] },
    sessionKey: "agent:main:main",
    workspaceDir: "/tmp/openclaw-domain-research",
    defaultGroupActivation: () => "mention" as const,
    resolvedVerboseLevel: "off" as const,
    resolvedReasoningLevel: "off" as const,
    resolveDefaultThinkingLevel: async () => undefined,
    provider: "slack",
    model: "test-model",
    contextTokens: 0,
    isGroup: false,
  } satisfies HandleCommandsParams;
}

describe("domain research command", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("builds a task that targets sites.json", () => {
    expect(buildDomainResearchTask("colorado ski towns")).toContain(
      "workspace/research/sites.json",
    );
    expect(buildDomainResearchTask("colorado ski towns")).not.toContain("cities.json");
  });

  it("spawns background site research with the provided scope", async () => {
    spawnSubagentDirectMock.mockResolvedValue(acceptedResult());

    const result = await handleDomainResearchCommand(buildParams(), true);

    expect(result).toEqual({
      shouldContinue: false,
      reply: {
        text: "Started background domain research for colorado ski towns (session agent:main:subagent:domain-research-uuid, run run-site).",
      },
    });
    expect(spawnSubagentDirectMock).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: "main",
        mode: "run",
        cleanup: "keep",
        expectsCompletionMessage: true,
        task: expect.stringContaining("Research colorado ski towns."),
      }),
      expect.objectContaining({
        agentSessionKey: "agent:main:main",
        agentChannel: "slack",
        agentAccountId: "default",
        agentTo: "channel:D123",
        agentThreadId: "1710000000.000100",
      }),
    );
  });

  it("anchors replies to the current message when not already in a thread", async () => {
    spawnSubagentDirectMock.mockResolvedValue(acceptedResult());

    const result = await handleDomainResearchCommand(
      buildParams({
        commandBodyNormalized: "/domain-research utah canyon towns",
        context: {
          MessageThreadId: undefined,
          MessageSid: "1776212405.293279",
        },
      }),
      true,
    );

    expect(result).toEqual({
      shouldContinue: false,
      reply: {
        text: "Started background domain research for utah canyon towns (session agent:main:subagent:domain-research-uuid, run run-site).",
        replyToId: "1776212405.293279",
      },
    });
    expect(spawnSubagentDirectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        agentThreadId: "1776212405.293279",
      }),
    );
  });

  it("ignores unauthorized senders", async () => {
    const result = await handleDomainResearchCommand(
      buildParams({ isAuthorizedSender: false }),
      true,
    );
    expect(result).toEqual({ shouldContinue: false });
    expect(spawnSubagentDirectMock).not.toHaveBeenCalled();
  });
});
