import { randomBytes } from "node:crypto";
import type { MockInstance, ParsedSpec, TrafficEntry } from "./types.ts";

const TRAFFIC_LIMIT = 200;

const mocks = new Map<string, MockInstance>();

function nextId(): string {
  return randomBytes(4).toString("hex");
}

export function createMock(raw: string, parsed: ParsedSpec): MockInstance {
  const instance: MockInstance = {
    id: nextId(),
    createdAt: new Date().toISOString(),
    raw,
    parsed,
    resources: new Map(),
    traffic: [],
    trafficSeq: 0,
  };
  mocks.set(instance.id, instance);
  return instance;
}

export function getMock(id: string): MockInstance | undefined {
  return mocks.get(id);
}

export function listMocks(): MockInstance[] {
  return [...mocks.values()];
}

export function recordTraffic(
  mock: MockInstance,
  entry: Omit<TrafficEntry, "id" | "at">,
): TrafficEntry {
  mock.trafficSeq += 1;
  const recorded: TrafficEntry = {
    id: mock.trafficSeq,
    at: new Date().toISOString(),
    ...entry,
  };
  mock.traffic.push(recorded);
  if (mock.traffic.length > TRAFFIC_LIMIT) mock.traffic.shift();
  return recorded;
}
