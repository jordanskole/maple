import {
  ClientEvent,
  createClient,
  EventType,
  MatrixError,
  MsgType,
  Preset,
  RoomEvent,
  SyncState,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from "matrix-js-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

/** The one room this probe uses, by local alias. */
const PROBE_ALIAS = "probe";

export type ProbeStatus = "signed-out" | "signing-in" | "ready" | "error";

export interface ProbeMessage {
  id: string;
  sender: string;
  body: string;
  ts: number;
}

export interface MatrixRoomState {
  status: ProbeStatus;
  error?: string;
  userId?: string;
  messages: ProbeMessage[];
  signIn(user: string, password: string): Promise<void>;
  send(body: string): Promise<void>;
  signOut(): void;
}

function toMessage(event: MatrixEvent): ProbeMessage | null {
  if (event.getType() !== EventType.RoomMessage) return null;
  const body = event.getContent().body;
  const id = event.getId();
  if (typeof body !== "string" || !id) return null;
  return { id, sender: event.getSender() ?? "", body, ts: event.getTs() };
}

function waitForSync(client: MatrixClient): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSync = (state: SyncState) => {
      if (state === SyncState.Prepared || state === SyncState.Syncing) {
        client.off(ClientEvent.Sync, onSync);
        resolve();
      } else if (state === SyncState.Error) {
        client.off(ClientEvent.Sync, onSync);
        reject(new Error("The first sync with the homeserver failed."));
      }
    };
    client.on(ClientEvent.Sync, onSync);
  });
}

async function joinOrCreateProbeRoom(client: MatrixClient, serverName: string): Promise<string> {
  const alias = `#${PROBE_ALIAS}:${serverName}`;
  try {
    const room = await client.joinRoom(alias);
    return room.roomId;
  } catch (cause) {
    // Create the room only when it does not exist; any other failure is real.
    if (!(cause instanceof MatrixError && cause.errcode === "M_NOT_FOUND")) throw cause;
    const created = await client.createRoom({
      room_alias_name: PROBE_ALIAS,
      name: "Probe",
      preset: Preset.PublicChat,
    });
    return created.room_id;
  }
}

/**
 * Signs in to a Matrix homeserver with a password, joins (or creates) the
 * probe room and keeps its messages live. A dev-only proof that the browser
 * can chat through our homeserver; not the family chat.
 */
export function useMatrixRoom(homeserverUrl: string): MatrixRoomState {
  const [status, setStatus] = useState<ProbeStatus>("signed-out");
  const [error, setError] = useState<string>();
  const [userId, setUserId] = useState<string>();
  const [messages, setMessages] = useState<ProbeMessage[]>([]);
  const clientRef = useRef<MatrixClient | null>(null);
  const roomIdRef = useRef<string | null>(null);

  const signOut = useCallback(() => {
    clientRef.current?.stopClient();
    clientRef.current?.removeAllListeners();
    clientRef.current = null;
    roomIdRef.current = null;
    setMessages([]);
    setUserId(undefined);
    setStatus("signed-out");
  }, []);

  useEffect(() => signOut, [signOut]);

  const signIn = useCallback(
    async (user: string, password: string) => {
      signOut();
      setStatus("signing-in");
      setError(undefined);
      try {
        const login = await createClient({ baseUrl: homeserverUrl }).loginRequest({
          type: "m.login.password",
          identifier: { type: "m.id.user", user },
          password,
        });
        const client = createClient({
          baseUrl: homeserverUrl,
          accessToken: login.access_token,
          userId: login.user_id,
          deviceId: login.device_id,
        });
        clientRef.current = client;

        const synced = waitForSync(client);
        await client.startClient({ initialSyncLimit: 50 });
        await synced;

        const serverName = login.user_id.split(":").slice(1).join(":");
        const roomId = await joinOrCreateProbeRoom(client, serverName);
        roomIdRef.current = roomId;

        const room: Room | null = client.getRoom(roomId);
        const history = (room?.getLiveTimeline().getEvents() ?? [])
          .map(toMessage)
          .filter((m): m is ProbeMessage => m !== null);
        setMessages(history);

        client.on(RoomEvent.Timeline, (event, eventRoom, toStartOfTimeline) => {
          if (toStartOfTimeline || eventRoom?.roomId !== roomIdRef.current) return;
          const message = toMessage(event);
          if (!message) return;
          setMessages((current) =>
            current.some((m) => m.id === message.id) ? current : [...current, message],
          );
        });

        setUserId(login.user_id);
        setStatus("ready");
      } catch (cause) {
        clientRef.current?.stopClient();
        clientRef.current = null;
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus("error");
      }
    },
    [homeserverUrl, signOut],
  );

  const send = useCallback(async (body: string) => {
    const client = clientRef.current;
    const roomId = roomIdRef.current;
    const text = body.trim();
    if (!client || !roomId || text === "") return;
    await client.sendMessage(roomId, { msgtype: MsgType.Text, body: text });
  }, []);

  return { status, error, userId, messages, signIn, send, signOut };
}
