// In-memory feed of what the agents did, streamed to the dashboard. The ledger of record is Hedera.
import { EventEmitter } from "node:events";

export const bus = new EventEmitter();
const recent = [];
export function emit(type, data) {
  const event = { type, at: new Date().toISOString(), ...data };
  recent.unshift(event);
  recent.length = Math.min(recent.length, 100);
  bus.emit("event", event);
  return event;
}
export const recentEvents = () => recent;
