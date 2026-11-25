export type Operation = {
  client_id: string;
  type: "farmer.upsert" | "offtake.create";
  payload: Record<string, unknown>;
};

export type Result = {
  client_id: string;
  status: "created" | "matched_existing" | "duplicate_replay" | "rejected";
  farmer_id?: number;
  national_id?: string;
  errors?: string[];
};

export type Farmer = {
  id: number;
  national_id: string;
  name: string;
  phone: string;
  updated_at: string;
};

export type Delta = {
  results: Farmer[];
  next_cursor: string | null;
  deleted_ids: number[];
  server_time: string;
};
