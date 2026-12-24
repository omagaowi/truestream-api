import { Db } from "mongodb";
import { LoggedInUserType, UserType } from "../../types";
import { dbAddNewUser, dbAddNewUserToken } from "../../models/dbUtils";
import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";

export const signUpNewUser = async (db: Db, data: UserType) => {
  return dbAddNewUser(db, data);
};

export const loginUser = async (
  db: Db,
  data: UserType
): Promise<LoggedInUserType> => {
  const token = jwt.sign(data, process.env.JWT_SECRET || "", {
    expiresIn: "30d",
  });

  await dbAddNewUserToken(db, {
    token_id: uuidv4(),
    token,
    user_id: data.user_id,
    time_added: Date.now(),
  });

  return { ...data, token };
};
