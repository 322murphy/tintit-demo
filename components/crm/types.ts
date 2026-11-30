export const IMPORT_FIELDS = ["first_name", "last_name", "company", "email", "phone", "type", "tags", "lead_source"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export type CustomerOption = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  fleetAccountId: string | null;
  locationId: string | null;
};
