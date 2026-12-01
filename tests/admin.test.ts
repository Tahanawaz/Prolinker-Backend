import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { adminPolicy } from '../src/modules/admin/admin.policy';
import { adminRepository } from '../src/modules/admin/admin.repository';
import { authGateway } from '../src/modules/auth/auth.gateway';
import { workersRepository } from '../src/modules/workers/workers.repository';
import { errorCode, IDS, loginAs, profileRow, workerRow, dataOf } from './helpers';

vi.mock('../src/lib/audit', () => ({ recordAudit: vi.fn(() => Promise.resolve()) }));

const app = createApp();

describe('adminPolicy', () => {
  const admin = { userId: IDS.admin, role: 'admin' as const };
  const owner = { userId: IDS.superAdmin, role: 'super_admin' as const };

  it('blocks acting on yourself', () => {
    expect(() => {
      adminPolicy.assertCanManageUser(admin, { id: IDS.admin, role: 'admin' });
    }).toThrow(/your own account/);
  });

  it('protects super admins from everyone', () => {
    expect(() => {
      adminPolicy.assertCanManageUser(owner, { id: IDS.otherAdmin, role: 'super_admin' });
    }).toThrow(/Super admin/);
  });

  it('lets only a super admin manage admins', () => {
    expect(() => {
      adminPolicy.assertCanManageUser(admin, { id: IDS.otherAdmin, role: 'admin' });
    }).toThrow(/Only a super admin/);
    expect(() => {
      adminPolicy.assertCanManageUser(owner, { id: IDS.otherAdmin, role: 'admin' });
    }).not.toThrow();
  });

  it('lets admins manage customers and workers', () => {
    expect(() => {
      adminPolicy.assertCanManageUser(admin, { id: IDS.customer, role: 'customer' });
    }).not.toThrow();
  });

  it('reserves role changes for the super admin', () => {
    expect(() => {
      adminPolicy.assertCanChangeRole(admin, { id: IDS.customer, role: 'customer' });
    }).toThrow(/Only a super admin can change roles/);
  });
});

describe('PATCH /admin/users/:id/status', () => {
  it('an admin cannot deactivate another admin', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(adminRepository, 'findUser').mockResolvedValue(
      profileRow({ id: IDS.otherAdmin, role: 'admin' }),
    );
    const ban = vi.spyOn(authGateway, 'setBanned');

    const res = await request(app)
      .patch(`/api/v1/admin/users/${IDS.otherAdmin}/status`)
      .set('Authorization', auth)
      .send({ isActive: false });

    expect(res.status).toBe(403);
    expect(ban).not.toHaveBeenCalled();
  });

  it('deactivating a user bans them at the identity provider too', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(adminRepository, 'findUser').mockResolvedValue(profileRow());
    const ban = vi.spyOn(authGateway, 'setBanned').mockResolvedValue();
    vi.spyOn(adminRepository, 'updateUser').mockResolvedValue(profileRow({ is_active: false }));
    vi.spyOn(workersRepository, 'updateAdmin').mockResolvedValue(workerRow());

    const res = await request(app)
      .patch(`/api/v1/admin/users/${IDS.customer}/status`)
      .set('Authorization', auth)
      .send({ isActive: false, reason: 'Fraudulent bookings' });

    expect(res.status).toBe(200);
    expect(ban).toHaveBeenCalledWith(IDS.customer, true);
    expect(dataOf(res).isActive).toBe(false);
  });

  it('undoes the ban if the database update fails', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(adminRepository, 'findUser').mockResolvedValue(profileRow());
    const ban = vi.spyOn(authGateway, 'setBanned').mockResolvedValue();
    vi.spyOn(adminRepository, 'updateUser').mockRejectedValue(new Error('db down'));

    const res = await request(app)
      .patch(`/api/v1/admin/users/${IDS.customer}/status`)
      .set('Authorization', auth)
      .send({ isActive: false });

    expect(res.status).toBe(500);
    expect(ban).toHaveBeenNthCalledWith(1, IDS.customer, true);
    expect(ban).toHaveBeenNthCalledWith(2, IDS.customer, false);
  });
});

describe('PATCH /admin/users/:id/role', () => {
  it('can never grant super_admin through the API', async () => {
    const auth = await loginAs('super_admin');
    const res = await request(app)
      .patch(`/api/v1/admin/users/${IDS.customer}/role`)
      .set('Authorization', auth)
      .send({ role: 'super_admin' });
    expect(res.status).toBe(422);
  });

  it('creates the worker profile when promoting someone to worker', async () => {
    const auth = await loginAs('super_admin');
    vi.spyOn(adminRepository, 'findUser').mockResolvedValue(profileRow());
    const ensure = vi.spyOn(workersRepository, 'ensureWorkerRow').mockResolvedValue();
    vi.spyOn(adminRepository, 'setRole').mockResolvedValue(profileRow({ role: 'worker' }));

    const res = await request(app)
      .patch(`/api/v1/admin/users/${IDS.customer}/role`)
      .set('Authorization', auth)
      .send({ role: 'worker' });

    expect(res.status).toBe(200);
    expect(ensure).toHaveBeenCalledWith(IDS.customer);
    expect(dataOf(res).role).toBe('worker');
  });
});

describe('worker verification', () => {
  it('cannot approve a worker with an incomplete profile', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(workersRepository, 'findByIdAdmin').mockResolvedValue({
      ...workerRow(),
      profile: null,
    });
    vi.spyOn(workersRepository, 'categoryIds').mockResolvedValue([]);
    const update = vi.spyOn(workersRepository, 'updateAdmin');

    const res = await request(app)
      .patch(`/api/v1/admin/workers/${IDS.worker}/verification`)
      .set('Authorization', auth)
      .send({ status: 'approved' });

    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('PROFILE_INCOMPLETE');
    expect(update).not.toHaveBeenCalled();
  });

  it('requires a reason when rejecting', async () => {
    const auth = await loginAs('admin');
    const res = await request(app)
      .patch(`/api/v1/admin/workers/${IDS.worker}/verification`)
      .set('Authorization', auth)
      .send({ status: 'rejected' });
    expect(res.status).toBe(422);
  });

  it('cannot grant the TEVTA badge without an uploaded certificate', async () => {
    const auth = await loginAs('admin');
    vi.spyOn(workersRepository, 'findByIdAdmin').mockResolvedValue({
      ...workerRow({ verification_status: 'approved' }),
      profile: null,
    });
    const res = await request(app)
      .patch(`/api/v1/admin/workers/${IDS.worker}/tevta`)
      .set('Authorization', auth)
      .send({ certified: true });
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('CERTIFICATE_MISSING');
  });
});

describe('GET /admin/users', () => {
  it('rejects search terms containing filter syntax', async () => {
    const auth = await loginAs('admin');
    const res = await request(app)
      .get('/api/v1/admin/users')
      .query({ q: 'a,role.eq.super_admin' })
      .set('Authorization', auth);
    expect(res.status).toBe(422);
  });

  it('caps page size to prevent huge scans', async () => {
    const auth = await loginAs('admin');
    const res = await request(app)
      .get('/api/v1/admin/users')
      .query({ pageSize: 5000 })
      .set('Authorization', auth);
    expect(res.status).toBe(422);
  });
});
