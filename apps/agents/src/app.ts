import { ChatRefusal, answerContext, postMessage, type Actor, type ChatDeps } from "@maple/chat";
import { PrincipalIdSchema, StartRunRequestSchema, agentsToAnswer, hasPermission, type StartRunResponse } from "@maple/schema";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import express, { type NextFunction, type Request, type Response } from "express";
import { answerToSave } from "./answer.js";
import {
  AgentDefinitionError,
  AgentNotFoundError,
  listAgents,
  loadAgent,
  memberNames,
  principalNames,
  type LoadedAgent,
} from "./load.js";
import { TooManyRunsError, type RunRegistry, type SaveAnswer } from "./runs.js";
import { buildTranscript } from "./transcript.js";

export type AppDeps = ChatDeps & {
  registry: RunRegistry;
  streamFor: (loaded: LoadedAgent, prompt: string, signal: AbortSignal) => AsyncIterable<AgentStreamEvent>;
};

// How far a client may fall behind before the server drops it.
const MAX_PENDING_BYTES = 256 * 1024;

// EventSource sends Last-Event-ID when it reconnects.
function lastSeenId(req: Request): number {
  const id = Number(req.get("Last-Event-ID") ?? 0);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

export function createApp({ prisma, store, registry, streamFor }: AppDeps): express.Express {
  const app = express();
  app.use(express.json({ limit: "256kb" }));

  app.get("/api/agents", async (req, res) => {
    const householdId = PrincipalIdSchema.safeParse(req.query.householdId);
    if (!householdId.success) {
      res.status(400).json({ error: "householdId must be a valid id" });
      return;
    }
    res.json(await listAgents(prisma, householdId.data));
  });

  app.post("/api/runs", async (req, res) => {
    const body = StartRunRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "invalid run request" });
      return;
    }
    const request = body.data;
    const { agentId } = request;
    // Checked up front to skip the database work; `start` checks again, since the awaits below can let others in.
    if (registry.full) {
      res.status(429).json({ error: "too_many_runs" });
      return;
    }

    let loaded: LoadedAgent;
    try {
      loaded = await loadAgent(prisma, agentId);
    } catch (error) {
      if (error instanceof AgentNotFoundError) {
        res.status(404).json({ error: "agent not found" });
        return;
      }
      if (error instanceof AgentDefinitionError) {
        console.error(`agent_id=${agentId}, error=${error.message} | agent definition unusable`);
        res.status(500).json({ error: "agent is not configured correctly" });
        return;
      }
      throw error;
    }

    const mayPost = hasPermission(loaded.agent.permissions, "create:message@self");
    const refusePosting = () => res.status(403).json({ error: "agent may not post messages" });

    let prompt: string;
    let save: SaveAnswer | undefined;
    if ("roomId" in request) {
      // Who is asking comes from the stored agent, never from the request.
      const actor: Actor = { id: loaded.agent.id, kind: "agent", householdId: loaded.agent.householdId };
      let asked: Awaited<ReturnType<typeof answerContext>>;
      try {
        asked = await answerContext({ prisma, store }, actor, request.roomId, request.messageId);
      } catch (error) {
        if (error instanceof ChatRefusal) {
          // One answer for every reason, so nobody learns that a room or message exists.
          res.status(404).json({ error: "message not found" });
          return;
        }
        throw error;
      }
      const { message, history, room } = asked;
      if (!agentsToAnswer(message, room.members).includes(actor.id)) {
        res.status(409).json({ error: "agent does not answer this message" });
        return;
      }
      if (!mayPost) {
        refusePosting();
        return;
      }
      prompt = buildTranscript(history, memberNames(room.members), loaded.agent.displayName, "last message");
      save = async (final, streamed, runId) => {
        const answer = answerToSave(final, streamed);
        if (!answer) return null;
        // The run's id, so a browser that lost the stream can tell which message answers its run.
        const data = { ...answer, parentId: message.parentId, clientId: runId, agentVersionId: loaded.versionId };
        return (await postMessage({ prisma, store }, actor, room.id, data)).id;
      };
    } else {
      if (!mayPost) {
        refusePosting();
        return;
      }
      const { messages } = request;
      const names = await principalNames(prisma, [...new Set(messages.map((m) => m.authorId)), loaded.agent.id]);
      prompt = buildTranscript(messages, names, loaded.agent.displayName);
    }
    let run;
    try {
      run = registry.start((signal) => streamFor(loaded, prompt, signal), loaded.versionId, save);
    } catch (error) {
      if (error instanceof TooManyRunsError) {
        res.status(429).json({ error: "too_many_runs" });
        return;
      }
      throw error;
    }
    const response: StartRunResponse = { runId: run.id };
    res.status(201).json(response);
  });

  app.get("/api/runs/:id/events", (req, res) => {
    const run = registry.get(req.params.id);
    if (!run) {
      res.sendStatus(404);
      return;
    }
    const after = lastSeenId(req);

    res.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 3000\n\n");

    const open = () => !res.writableEnded && !res.destroyed;
    const heartbeat = setInterval(() => {
      if (open()) res.write(": ping\n\n");
    }, 15_000);

    const unsubscribe = run.subscribe(after, (event) => {
      if (!open()) return;
      const { id, ...runEvent } = event;
      res.write(`id: ${id}\ndata: ${JSON.stringify(runEvent)}\n\n`);
      if (event.type === "final") res.end();
      // Drop a client that stopped reading; EventSource reconnects with Last-Event-ID.
      else if (res.writableLength > MAX_PENDING_BYTES) res.destroy();
    });

    // Already finished and nothing left to replay (Last-Event-ID at or past the final): end now, not ping forever.
    if (run.finished && !res.writableEnded) res.end();

    // A dropped connection only unsubscribes. The run keeps going for a reconnect.
    res.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // Last: log with route context, answer in JSON, never leak a stack or HTML page.
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (typeof error === "object" && error !== null && (error as { type?: unknown }).type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid JSON" });
      return;
    }
    if (typeof error === "object" && error !== null && (error as { type?: unknown }).type === "entity.too.large") {
      res.status(413).json({ error: "request too large" });
      return;
    }
    console.error(`${req.method} ${req.path} | request failed`, error);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
