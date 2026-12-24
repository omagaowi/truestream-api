import { Db } from "mongodb";
import { TokenType, UserType } from "../types";

export const dbFindUserByGoogleID = async (db: Db, google_id: string) => {
  const user = await db.collection<UserType>("users").findOne({ google_id });
  if (!user) {
    throw new Error("no user found");
  }
  const { _id, ...result } = user;
  return result;
};

export const dbFindUserByUserID = async (db: Db, user_id: string) => {
  const user = await db.collection<UserType>("users").findOne({ user_id });
  if (!user) {
    throw new Error("no user found");
  }
  const { _id, ...result } = user;
  return result;
};

export const dbAddNewUser = async (db: Db, data: UserType) => {
  const users = db.collection<UserType>("users");
  if (await users.findOne({ google_id: data.google_id })) {
    throw new Error("User with this Google ID already exists");
  }
  if (await users.findOne({ user_id: data.user_id })) {
    throw new Error("User with this User ID already exists");
  }
  return users.insertOne({ ...data });
};

export const dbFindTokensByUserId = async (
  db: Db,
  user_id: string
): Promise<TokenType[]> => {
  const tokens = await db.collection<TokenType>("tokens").find({ user_id }).toArray();
  return tokens.map(({ _id, ...token }) => token);
};

export const dbFindToken = async (db: Db, token: string) => {
  const result = await db.collection<TokenType>("tokens").findOne({ token });
  if (!result) {
    throw new Error("no token found");
  }
  return result;
};

export const dbDeleteTokensByUserID = async (db: Db, user_id: string) => {
  return db.collection<TokenType>("tokens").deleteMany({ user_id });
};

export const dbDeleteToken = async (db: Db, token: string) => {
  return db.collection<TokenType>("tokens").deleteOne({ token });
};

export const dbAddNewUserToken = async (db: Db, data: TokenType) => {
  const tokens = await dbFindTokensByUserId(db, data.user_id);
  // Keep the three most recent sessions for each user.
  const oldestTokens = tokens.sort((a, b) => a.time_added - b.time_added);
  for (const token of oldestTokens.slice(0, Math.max(0, tokens.length - 2))) {
    await dbDeleteToken(db, token.token);
  }
  return db.collection<TokenType>("tokens").insertOne({ ...data });
};
