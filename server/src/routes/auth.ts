import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User";
import { logActivity } from "../models/Activity";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";
import { signAccessToken, signRefreshToken, verifyRefreshToken, type JwtUser } from "../utils/jwt";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

const refreshSchema = z.object({ refreshToken: z.string().min(10) });

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(200),
});

function publicUser(u: { _id: unknown; email: string; name: string; role: string }) {
  return { id: String(u._id), email: u.email, name: u.name, role: u.role };
}

/** POST /api/v1/auth/login */
authRouter.post(
  "/login",
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const user = await User.findOne({ email: email.toLowerCase() });
    const valid = user && user.active && (await bcrypt.compare(password, user.passwordHash));
    if (!valid) {
      await logActivity({
        type: "auth.login_failed",
        message: `Failed login attempt for ${email}`,
        metadata: { email, ip: req.ip },
      });
      throw AppError.unauthorized("Invalid email or password");
    }

    const jwtUser: JwtUser = {
      id: String(user!._id),
      email: user!.email,
      name: user!.name,
      role: user!.role as JwtUser["role"],
    };
    const accessToken = signAccessToken(jwtUser);
    const { token: refreshToken } = signRefreshToken(jwtUser);

    user!.lastLoginAt = new Date();
    await user!.save();
    await logActivity({ type: "auth.login", userId: user!._id, message: `${user!.email} logged in` });

    res.json({ accessToken, refreshToken, user: publicUser(user!) });
  })
);

/** POST /api/v1/auth/refresh — rotates the refresh token. */
authRouter.post(
  "/refresh",
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    const { refreshToken } = req.body as z.infer<typeof refreshSchema>;
    let payload: ReturnType<typeof verifyRefreshToken>;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw AppError.unauthorized("Invalid refresh token");
    }
    const user = await User.findById(payload.id);
    if (!user || !user.active) throw AppError.unauthorized("User deactivated");

    const jwtUser: JwtUser = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      role: user.role as JwtUser["role"],
    };
    const accessToken = signAccessToken(jwtUser);
    const { token: newRefresh } = signRefreshToken(jwtUser);
    res.json({ accessToken, refreshToken: newRefresh });
  })
);

/** POST /api/v1/auth/logout */
authRouter.post(
  "/logout",
  validate(refreshSchema),
  asyncHandler(async (_req, res) => {
    // Stateless JWTs: the client discards the tokens. Kept for API symmetry.
    res.json({ ok: true });
  })
);

/** GET /api/v1/auth/me */
authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user!.id).lean();
    if (!user) throw AppError.notFound("User not found");
    res.json({ user: publicUser(user) });
  })
);

/** PUT /api/v1/auth/password */
authRouter.put(
  "/password",
  requireAuth,
  validate(passwordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof passwordSchema>;
    const user = await User.findById(req.user!.id);
    if (!user) throw AppError.notFound("User not found");
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw AppError.unauthorized("Current password is incorrect");
    }
    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    res.json({ ok: true });
  })
);
