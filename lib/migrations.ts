import type { Db } from "mongodb";

const legacyOwnerId = "local-single-user";

/** Assigns the pre-authentication dataset to the first account created in this database. */
export async function claimLegacyData(database: Db, userId: string, email: string): Promise<void> {
  const claimEmail = process.env.LEGACY_DATA_CLAIM_EMAIL?.trim().toLowerCase();
  if (!claimEmail || claimEmail !== email.toLowerCase()) return;
  const session = database.client.startSession();
  try {
    await session.withTransaction(async () => {
      const users = await database.collection("users").countDocuments({}, { session });
      if (users !== 1) return;
      const workspaces = database.collection("workspaces");
      const legacyWorkspaces = await workspaces.find({ ownerId: legacyOwnerId }, { session }).toArray();
      const workspaceIds = legacyWorkspaces.map(({ _id }) => _id);
      if (workspaceIds.length) {
        await workspaces.updateMany({ _id: { $in: workspaceIds }, ownerId: legacyOwnerId }, { $set: { userId, updatedAt: new Date(), version: 1 }, $unset: { ownerId: "" } }, { session });
        for (const collection of ["habits", "habitCompletions", "journalEntries", "workspaceSettings"]) {
          await database.collection(collection).updateMany(
            { workspaceId: { $in: workspaceIds }, userId: { $exists: false } },
            { $set: { userId, version: 1 } }, { session },
          );
        }
        await database.collection("userProfiles").updateOne(
          { ownerId: legacyOwnerId }, { $set: { userId, updatedAt: new Date(), version: 1 }, $unset: { ownerId: "" } }, { session },
        );
      }
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
  } finally { await session.endSession(); }
}

