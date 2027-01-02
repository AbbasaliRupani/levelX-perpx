import * as express from "express";

declare global {
  namespace Express {
    interface Request {
      user_id?: string; // Adjust type to 'number' if your IDs are numeric
    }
  }
}
