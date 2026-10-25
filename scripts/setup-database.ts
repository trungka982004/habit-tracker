import { MongoClient } from "mongodb";
import { ensureDatabaseSchema } from "../lib/schema";

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DB || "habitual";

if (!uri) {
  console.error("MONGODB_URI is missing. Add it to .env.local first.");
  process.exit(1);
}

const client = new MongoClient(uri);

async function main() {
  try {
    await client.connect();
    const database = client.db(databaseName);
    const readyCollections = await ensureDatabaseSchema(database);
    console.log(`MongoDB schema ready in '${databaseName}': ${readyCollections.join(", ")}`);
  } catch (error) {
    const details = error && typeof error === "object"
      ? {
          name: "name" in error ? String(error.name) : "unknown",
          code: "code" in error ? String(error.code) : "unknown",
          codeName: "codeName" in error ? String(error.codeName) : "unknown",
          causeCode: "cause" in error && error.cause && typeof error.cause === "object" && "code" in error.cause ? String(error.cause.code) : "unknown",
        }
      : { name: "unknown", code: "unknown", codeName: "unknown", causeCode: "unknown" };
    console.error(`MongoDB schema setup failed: ${JSON.stringify(details)}.`);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

void main();
