import type { User } from "./User";

export interface PreAuthKey {
  id: string;
  key: string;
  user: User | null;
  reusable: boolean;
  ephemeral: boolean;
  used: boolean;
  // `null` from Headscale 0.30 for a key that never expires; older releases
  // send Go's zero time.
  expiration: string | null;
  createdAt: string;
  aclTags: string[];
}
