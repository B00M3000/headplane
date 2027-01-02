import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect, test } from "vitest";

import { createDbClient } from "~/server/db/client.server";
import { users } from "~/server/db/schema";

import { tempDir } from "../../support/temp";

// The migrations 0.6.2 shipped, and when its journal says they were created.
// It recorded that time and a hash for each, but not the name.
const MIGRATIONS_0_6_2 = [
  { folder: "20250619175127_spicy_bloodscream", when: 1750355487927 },
  { folder: "20250818220542_naive_lilith", when: 1755554742267 },
  { folder: "20250819153327_square_bloodstorm", when: 1755617607599 },
];

async function createDatabaseFrom0_6_2(capsBySubject: Record<string, number>) {
  const path = join(await tempDir(), "hp_persist.db");
  const db = new DatabaseSync(path);

  db.exec(
    "CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)",
  );
  for (const { folder, when } of MIGRATIONS_0_6_2) {
    const sql = await readFile(join("drizzle", folder, "migration.sql"), "utf-8");
    db.exec(sql);
    db.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)").run(
      createHash("sha256").update(sql).digest("hex"),
      when,
    );
  }

  const insert = db.prepare("INSERT INTO users (id, sub, caps, onboarded) VALUES (?, ?, ?, 1)");
  for (const [subject, caps] of Object.entries(capsBySubject)) {
    insert.run(`id-${subject}`, subject, caps);
  }

  db.close();
  return path;
}

test("every user keeps their role when upgrading from 0.6.2", async () => {
  // The numbers are spelled out because they are what old databases hold,
  // whatever the roles are made of today.
  const path = await createDatabaseFrom0_6_2({
    owner: 65535,
    admin: 32767,
    "network-admin": 30015,
    "it-admin": 8171,
    // Up to 0.6.3, before auditors could generate their own auth keys
    auditor: 1323,
    // After that, until roles were stored by name
    "later-auditor": 66859,
    member: 0,
  });

  const db = await createDbClient(path);
  const rows = db.select({ sub: users.sub, role: users.role }).from(users).all();
  db.$client.close();

  expect(Object.fromEntries(rows.map(({ sub, role }) => [sub, role]))).toEqual({
    owner: "owner",
    admin: "admin",
    "network-admin": "network_admin",
    "it-admin": "it_admin",
    auditor: "auditor",
    "later-auditor": "auditor",
    member: "member",
  });
});
