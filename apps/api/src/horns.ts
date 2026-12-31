import { WebSocket } from "ws";

// The race horns that are connected right now. In memory, so it needs a single API
// process, like liveTracking.ts.

export const HORN_SERIAL = /^[0-9A-F]{12}$/;

export interface HornConnection {
  // Null while its firmware is too old to send one.
  serialNumber: string | null;
  address: string;
  connectedAt: Date;
}

const horns = new Map<WebSocket, HornConnection>();

export function addHorn(
  ws: WebSocket,
  serialNumber: string | null,
  address: string,
) {
  horns.set(ws, { serialNumber, address, connectedAt: new Date() });
}

export function removeHorn(ws: WebSocket) {
  horns.delete(ws);
}

// After a reconnect the old socket can linger until its ping times out, so each
// serial number is listed once: the map is in connection order and the newest wins.
export function connectedHorns(): HornConnection[] {
  const connected = new Map<string | WebSocket, HornConnection>();
  for (const [ws, horn] of horns) {
    if (ws.readyState === WebSocket.OPEN) {
      connected.set(horn.serialNumber ?? ws, horn);
    }
  }
  return [...connected.values()];
}

export function isHornConnected(serialNumber: string): boolean {
  return connectedHorns().some((horn) => horn.serialNumber === serialNumber);
}

// Sounds the horns for `duration` ms and returns the ones that aren't connected.
// Sending only hands the packet to the network, so no horn waits for another one.
export function soundHorns(serialNumbers: string[], duration: number) {
  const missed = new Set(serialNumbers);
  const packet = new Uint8Array([
    0x02,
    (duration >> 8) & 0xff,
    duration & 0xff,
  ]);
  for (const [ws, { serialNumber }] of horns) {
    if (
      serialNumber &&
      serialNumbers.includes(serialNumber) &&
      ws.readyState === WebSocket.OPEN
    ) {
      ws.send(packet, { binary: true });
      missed.delete(serialNumber);
    }
  }
  return [...missed];
}
