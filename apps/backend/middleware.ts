import type { Request, Response, NextFunction } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
export function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const token = req.headers.token as string;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;
    if (decoded && decoded.user_id) {
      req.user_id = decoded.user_id;
      next();
    } else {
      res.status(403).json({
        message: "Incorrect Token",
      });
    }
  } catch (e) {
    res.status(403).json({
      message: "incorrect token",
    });
  }
}
