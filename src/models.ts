// models.ts
export type ModelStatus = "available" | "dev" | "unavailable";

export interface ModelOption {
  id: string;
  version: string;
  tag?: string;
  status: ModelStatus;
  statusLabel?: string;
}

export const MODELS: ModelOption[] = [
  { id: "annastasis-1.00", version: "1.00", tag: "Beta", status: "available" },
  {
    id: "annastasis-15.3",
    version: "15.3",
    tag: "Beta",
    status: "dev",
    statusLabel: "under development",
  },
  {
    id: "annastasis-15.4",
    version: "15.4",
    status: "unavailable",
    statusLabel: "unavailable",
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;