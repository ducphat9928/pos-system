import type { NextFunction, Request, Response } from 'express';
import { verifyAdminToken, type AdminClaims, type AdminRole } from '../auth/jwt.js';
import { HttpError } from './errors.js';

declare global {
  namespace Express {
    interface Request {
      admin?: AdminClaims;
    }
  }
}

/** Bắt buộc đăng nhập Admin; `roles` giới hạn vai trò được phép. */
export function requireAdmin(...roles: AdminRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new HttpError(401, 'Chưa đăng nhập'));
    try {
      req.admin = await verifyAdminToken(token);
    } catch {
      return next(new HttpError(401, 'Phiên đăng nhập hết hạn hoặc không hợp lệ'));
    }
    if (roles.length && !roles.includes(req.admin.role)) return next(new HttpError(403, 'Không có quyền thực hiện'));
    next();
  };
}
