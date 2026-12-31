import { createServer } from "http";
import { WebSocketServer } from "ws";
import * as config from "./config";
import { addHorn, HORN_SERIAL, removeHorn } from "./horns";

// The WebSocket server is for horns only. They send nothing after connecting; the
// server sends them binary commands (horns.ts). People sound horns through the API
// (horn.sound), never this socket.

// Sent by the horn when it connects: its hardware id, as Trackable's gateways do.
// Older firmware doesn't send it.
const HORN_ID_HEADER = "x-horn-id";

const PING_INTERVAL_MS = 10_000;

export const generateServer = () => {
  const wsserver = createServer();
  const wss = new WebSocketServer({ server: wsserver });
  console.log(`WebSocket server is running on ${config.WS_URL}`);

  wss.on("connection", (ws, req) => {
    ws.on("error", (err) => console.error("[horn] socket error:", err));

    // Only browsers send an origin: an old copy of the web app, not a horn.
    if (req.headers.origin) {
      ws.close(1008, "This socket is for horns only");
      return;
    }

    // Behind a proxy the horn's address is in X-Forwarded-For.
    const address =
      req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "unknown";
    const sentId = req.headers[HORN_ID_HEADER]?.toString().toUpperCase();
    const serialNumber = sentId && HORN_SERIAL.test(sentId) ? sentId : null;
    const label = `${serialNumber ?? "without a serial number"} (${address})`;
    addHorn(ws, serialNumber, address);
    console.log(`[horn] ${label} connected`);

    // A horn that loses power or network never closes its socket, so ping it, and
    // drop the connection if it hasn't answered by the next ping.
    let answered = true;
    ws.on("pong", () => {
      answered = true;
    });
    const pinger = setInterval(() => {
      if (!answered) {
        ws.terminate();
        return;
      }
      answered = false;
      ws.ping();
    }, PING_INTERVAL_MS);

    ws.on("close", (code) => {
      clearInterval(pinger);
      removeHorn(ws);
      console.log(`[horn] ${label} disconnected (code ${code})`);
    });
  });
  return wsserver;
};
