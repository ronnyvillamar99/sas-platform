import mongoose from "mongoose";
import { env } from "../config/env";

export async function connectDb(uri = env.mongodbUri): Promise<typeof mongoose> {
  mongoose.set("strictQuery", true);
  const conn = await mongoose.connect(uri);
  // eslint-disable-next-line no-console
  console.log(`[db] connected → ${conn.connection.host}/${conn.connection.name}`);
  return conn;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
