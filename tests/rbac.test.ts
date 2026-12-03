import type { UserRole } from '@prolinker/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { adminRepository } from '../src/modules/admin/admin.repository';
import { authGateway } from '../src/modules/auth/auth.gateway';
import { IDS, loginAs, profileRow, dataOf } from './helpers';

vi.mock('../src/lib/audit', () => ({ recordAudit: vi.fn(() => Promise.resolve()) }));

const app = createApp();

type Method = 'get' | 'post' | 'patch';

interface Case {
  method: Method;
  path: string;
  body?: object;
  allowed: UserRole[];
}

/**
 * The access matrix. Requests from disallowed roles must be rejected with 403
 * by middleware, before any service code (or database) is touched.
 */
const MATRIX: Case[] = [
  { method: 'get', path: '/admin/stats', allowed: ['admin', 'super_admin'] },
  { method: 'get', path: '/admin/analytics', allowed: ['admin', 'super_admin'] },
  { method: 'get', path: '/admin/users', allowed: ['admin', 'super_admin'] },
  { method: 'get', path: '/admin/workers', allowed: ['admin', 'super_admin'] },
  {
    method: 'post',
    path: '/admin/admins',
    body: { fullName: 'New Admin', email: 'new@example.com', password: 'Str0ngPassw0rd' },
    allowed: ['super_admin'],
  },
  {
    method: 'patch',
    path: `/admin/users/${IDS.customer}/role`,
    body: { role: 'worker' },
    allowed: ['super_admin'],
  },
  {
    method: 'patch',
    path: '/admin/settings',
    body: { commissionRate: 0.12 },
    allowed: ['super_admin'],
  },
  { method: 'get', path: '/admin/audit-logs', allowed: ['super_admin'] },
  { method: 'get', path: '/worker/profile', allowed: ['worker'] },
  {
    method: 'post',
    path: '/worker/documents/upload-url',
    body: { type: 'cnic', contentType: 'image/jpeg' },
    allowed: ['worker'],
  },
  {
    method: 'post',
    path: '/bookings',
    body: {
      workerId: IDS.worker,
      categoryId: IDS.category,
      description: 'Kitchen sink is leaking',
      address: 'House 1, Gulberg',
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
    allowed: ['customer'],
  },
  { method: 'post', path: `/bookings/${IDS.booking}/accept`, allowed: ['worker'] },
  { method: 'post', path: `/bookings/${IDS.booking}/start`, allowed: ['worker'] },
  {
    method: 'post',
    path: `/bookings/${IDS.booking}/cancel`,
    allowed: ['customer', 'admin', 'super_admin'],
  },
];

const ROLES: UserRole[] = ['customer', 'worker', 'admin', 'super_admin'];

describe('role-based access control', () => {
  const denied = MATRIX.flatMap((c) =>
    ROLES.filter((role) => !c.allowed.includes(role)).map((role) => ({ ...c, role })),
  );

  it.each(denied)('$role cannot $method $path', async ({ method, path, body, role }) => {
    const auth = await loginAs(role);
    const res = await request(app)
      [method](`/api/v1${path}`)
      .set('Authorization', auth)
      .send(body ?? {});
    expect(res.status).toBe(403);
  });

  it.each(MATRIX.map((c) => ({ ...c })))(
    'anonymous cannot $method $path',
    async ({ method, path, body }) => {
      const res = await request(app)
        [method](`/api/v1${path}`)
        .send(body ?? {});
      expect(res.status).toBe(401);
    },
  );

  it('admins can read platform stats', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(adminRepository, 'stats').mockResolvedValue({
      usersByRole: { customer: 10, worker: 4 },
      activeUsers: 14,
      newUsersLast30Days: 3,
      workersByVerification: { pending: 2, approved: 2 },
      tevtaCertifiedWorkers: 1,
      bookingsByStatus: { pending: 1 },
      revenue: { gross: 0, commission: 0, workerPayouts: 0, emergencyFundContributions: 0 },
      emergencyFundBalance: 0,
      pendingFundRequests: 0,
      openComplaints: 0,
    });
    const res = await request(app).get('/api/v1/admin/stats').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(dataOf(res).usersByRole).toEqual({ customer: 10, worker: 4 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('a super admin can create an admin account', async () => {
    const auth = await loginAs('super_admin');
    vi.spyOn(authGateway, 'createConfirmedUser').mockResolvedValue(IDS.otherAdmin);
    const setRole = vi
      .spyOn(adminRepository, 'setRole')
      .mockResolvedValue(
        profileRow({ id: IDS.otherAdmin, role: 'admin', email: 'new@example.com' }),
      );

    const res = await request(app)
      .post('/api/v1/admin/admins')
      .set('Authorization', auth)
      .send({ fullName: 'New Admin', email: 'new@example.com', password: 'Str0ngPassw0rd' });

    expect(res.status).toBe(201);
    expect(setRole).toHaveBeenCalledWith(IDS.otherAdmin, 'admin');
    expect(dataOf(res)).toMatchObject({ id: IDS.otherAdmin, role: 'admin' });
  });

  it('rolls back the auth account if promoting the new admin fails', async () => {
    const auth = await loginAs('super_admin');
    vi.spyOn(authGateway, 'createConfirmedUser').mockResolvedValue(IDS.otherAdmin);
    vi.spyOn(adminRepository, 'setRole').mockRejectedValue(new Error('db down'));
    const deleteUser = vi.spyOn(authGateway, 'deleteUser').mockResolvedValue();

    const res = await request(app)
      .post('/api/v1/admin/admins')
      .set('Authorization', auth)
      .send({ fullName: 'New Admin', email: 'new@example.com', password: 'Str0ngPassw0rd' });

    expect(res.status).toBe(500);
    expect(deleteUser).toHaveBeenCalledWith(IDS.otherAdmin);
  });

  it('deactivated users are locked out of every protected route', async () => {
    const auth = await loginAs('customer', { active: false });
    const res = await request(app).get('/api/v1/dashboard').set('Authorization', auth);
    expect(res.status).toBe(403);
  });
});
