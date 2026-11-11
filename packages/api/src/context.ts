import type { Session } from "@moko/auth";
import type { Database } from "@moko/db";

export type Context = {
  session: Session | null;
  db: Database;
};
