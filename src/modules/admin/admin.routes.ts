import {
  adminUserListQuerySchema,
  analyticsQuerySchema,
  adminWorkerListQuerySchema,
  auditLogQuerySchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  createAdminSchema,
  documentParamsSchema,
  idParamsSchema,
  platformSettingsSchema,
  setTevtaSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  verifyWorkerSchema,
} from '@prolinker/shared';
import { Router } from 'express';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { authenticate } from '../../middleware/authenticate';
import { getAuth, requireAdmin, requireSuperAdmin } from '../../middleware/requireRole';
import { categoriesService } from '../categories/categories.service';
import { adminService } from './admin.service';

/**
 * /admin: admin portal API. Every route requires admin or super_admin;
 * owner-level routes additionally require super_admin. Fine-grained rules
 * (e.g. admins cannot touch other admins) live in admin.policy.ts.
 */
export const adminRouter = Router();

adminRouter.use(authenticate, requireAdmin);

// Admin data must never be cached by browsers or proxies.
adminRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

adminRouter.get(
  '/analytics',
  handler({ query: analyticsQuerySchema }, async ({ res, query }) => {
    sendSuccess(res, await adminService.analytics(query));
  }),
);

adminRouter.get(
  '/stats',
  handler({}, async ({ res }) => {
    sendSuccess(res, await adminService.stats());
  }),
);

// ---- Users ------------------------------------------------------------------
adminRouter.get(
  '/users',
  handler({ query: adminUserListQuerySchema }, async ({ res, query }) => {
    sendSuccess(res, await adminService.listUsers(query));
  }),
);

adminRouter.get(
  '/users/:id',
  handler({ params: idParamsSchema }, async ({ res, params }) => {
    sendSuccess(res, await adminService.getUser(params.id));
  }),
);

adminRouter.patch(
  '/users/:id/status',
  handler(
    { params: idParamsSchema, body: updateUserStatusSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(res, await adminService.setUserStatus(getAuth(req), params.id, body, req.ip));
    },
  ),
);

adminRouter.patch(
  '/users/:id/role',
  requireSuperAdmin,
  handler(
    { params: idParamsSchema, body: updateUserRoleSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(res, await adminService.setUserRole(getAuth(req), params.id, body.role, req.ip));
    },
  ),
);

adminRouter.post(
  '/admins',
  requireSuperAdmin,
  handler({ body: createAdminSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await adminService.createAdmin(getAuth(req), body, req.ip), 201);
  }),
);

// ---- Workers ----------------------------------------------------------------
adminRouter.get(
  '/workers',
  handler({ query: adminWorkerListQuerySchema }, async ({ res, query }) => {
    sendSuccess(res, await adminService.listWorkers(query));
  }),
);

adminRouter.patch(
  '/workers/:id/verification',
  handler(
    { params: idParamsSchema, body: verifyWorkerSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(res, await adminService.verifyWorker(getAuth(req), params.id, body, req.ip));
    },
  ),
);

adminRouter.patch(
  '/workers/:id/tevta',
  handler({ params: idParamsSchema, body: setTevtaSchema }, async ({ req, res, params, body }) => {
    sendSuccess(res, await adminService.setTevta(getAuth(req), params.id, body.certified, req.ip));
  }),
);

adminRouter.get(
  '/workers/:id/documents/:type',
  handler({ params: documentParamsSchema }, async ({ req, res, params }) => {
    sendSuccess(
      res,
      await adminService.getWorkerDocument(getAuth(req), params.id, params.type, req.ip),
    );
  }),
);

// ---- Categories ---------------------------------------------------------------
adminRouter.get(
  '/categories',
  handler({}, async ({ res }) => {
    sendSuccess(res, await categoriesService.listAll());
  }),
);

adminRouter.post(
  '/categories',
  handler({ body: categoryCreateSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await categoriesService.create(getAuth(req), body, req.ip), 201);
  }),
);

adminRouter.patch(
  '/categories/:id',
  handler(
    { params: idParamsSchema, body: categoryUpdateSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(res, await categoriesService.update(getAuth(req), params.id, body, req.ip));
    },
  ),
);

// ---- Platform settings & audit ----------------------------------------------------
adminRouter.get(
  '/settings',
  handler({}, async ({ res }) => {
    sendSuccess(res, await adminService.getSettings());
  }),
);

adminRouter.patch(
  '/settings',
  requireSuperAdmin,
  handler({ body: platformSettingsSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await adminService.updateSettings(getAuth(req), body, req.ip));
  }),
);

adminRouter.get(
  '/audit-logs',
  requireSuperAdmin,
  handler({ query: auditLogQuerySchema }, async ({ res, query }) => {
    sendSuccess(res, await adminService.listAuditLogs(query));
  }),
);
