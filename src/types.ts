import { Request } from "express";

export interface UserType {
  google_id: string;
  user_id: string;
  email: string;
  first_name: string;
  last_name: string;
  profile_pic: string;
  time_added: number;
}

export interface LoggedInUserType extends UserType {
  token: string;
}

export interface TokenType {
  user_id: string;
  token: string;
  time_added: number;
  token_id: string;
}

export interface AuthRequest extends Request {
  auth?: {
    user: UserType | false;
    error: string | false;
  };
}
