import { MongoClient, type Db } from "mongodb";

const databaseName = process.env.MONGODB_DB || "habitual";

const globalMongo = globalThis as typeof globalThis & {
  mongoClientPromise?: Promise<MongoClient>;
};

export async function getDatabase(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is missing. Add it to .env.local before using MongoDB.");
  }

  let clientPromise = globalMongo.mongoClientPromise;
  if (!clientPromise) {
    clientPromise = new MongoClient(uri).connect().catch((error) => {
      delete globalMongo.mongoClientPromise;
      throw error;
    });
    if (process.env.NODE_ENV !== "production") {
      globalMongo.mongoClientPromise = clientPromise;
    }
  }

  try {
    const client = await clientPromise;
    return client.db(databaseName);
  } catch (error) {
    delete globalMongo.mongoClientPromise;
    throw error;
  }
}
