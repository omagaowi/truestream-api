import "dotenv/config";
import { MongoClient, Db } from "mongodb";

let dbConnection: Db | null = null;

type ConnectCallback = (err: Error | null) => void;

const dbConnector = {
  connectToDb: (cb: ConnectCallback) => {
    const uri = process.env.MONGO_DB || "mongodb://127.0.0.1:27017/api";

    MongoClient.connect(uri)
      .then((client) => {
        dbConnection = client.db();
        cb(null);
      })
      .catch((err: Error) => {
        cb(err);
      });
  },

  getDb: (): Db => {
    if (!dbConnection) {
      throw new Error("DB not initialized. Call connectToDb first.");
    }
    return dbConnection;
  },
};

export default dbConnector;
