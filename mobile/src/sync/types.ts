export type Operation = {
  client_id: string;
  type:
    | "farmer.upsert"
    | "offtake.create"
    | "farmer.update"
    | "fodder.enroll"
    | "fodder.update"
    | "training.create"
    | "per_diem.create"
    | "fuel.create";
  payload: Record<string, unknown>;
};

export type Result = {
  client_id: string;
  status: "created" | "matched_existing" | "duplicate_replay" | "rejected";
  farmer_id?: number;
  group_id?: number;
  training_id?: number;
  requisition_id?: number;
  update_request_id?: number;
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

type FarmerUpdateProfile = Farmer & {
  gender: string;
  id_is_generated: boolean;
  can_update: boolean;
  update_status?: "pending" | "approved" | "rejected" | null;
};

export type EditableFarmer = FarmerUpdateProfile & {
  registration: {
    id: number;
    date: string;
    county: string;
    location: string;
    updated_at: string;
    details: Record<string, unknown>;
  };
};

export type EditableFodderFarmer = FarmerUpdateProfile & {
  fodder: {
    id: number;
    name: string;
    county: string;
    subcounty: string;
    ward: string;
    location: string;
    total_acres: string | null;
    age: string | null;
    updated_at: string;
  };
};
