import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { bookingsRepository, type BookingRow } from '../src/modules/bookings/bookings.repository';
import { workersRepository } from '../src/modules/workers/workers.repository';
import { errorCode, IDS, loginAs, workerRow, dataOf } from './helpers';

vi.mock('../src/lib/audit', () => ({ recordAudit: vi.fn(() => Promise.resolve()) }));

const app = createApp();
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

function bookingRow(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    id: IDS.booking,
    customer_id: IDS.customer,
    worker_id: IDS.worker,
    category_id: IDS.category,
    description: 'Kitchen sink is leaking',
    address: 'House 1, Gulberg',
    city: 'Lahore',
    lat: null,
    lng: null,
    scheduled_at: tomorrow(),
    status: 'pending',
    quoted_amount: null,
    final_amount: null,
    cancel_reason: null,
    accepted_at: null,
    rejected_at: null,
    started_at: null,
    completed_at: null,
    cancelled_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    category: { id: IDS.category, name: 'Plumber', slug: 'plumber' },
    ...overrides,
  };
}

describe('worker self-service', () => {
  it("cannot point the profile at another user's document", async () => {
    const auth = await loginAs('worker');
    const update = vi.spyOn(workersRepository, 'updateOwn');
    const res = await request(app)
      .patch('/api/v1/worker/profile')
      .set('Authorization', auth)
      .send({ cnicDocumentPath: `${IDS.customer}/cnic-1700000000000.jpg` });

    expect(res.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it('cannot reference a TEVTA file as the CNIC document', async () => {
    const auth = await loginAs('worker');
    const res = await request(app)
      .patch('/api/v1/worker/profile')
      .set('Authorization', auth)
      .send({ cnicDocumentPath: `${IDS.worker}/tevta-1700000000000.jpg` });
    expect(res.status).toBe(403);
  });

  it('cannot go online before being approved', async () => {
    const auth = await loginAs('worker');
    vi.spyOn(workersRepository, 'findOwn').mockResolvedValue({ ...workerRow(), profile: null });
    vi.spyOn(workersRepository, 'categoryIds').mockResolvedValue([]);
    const update = vi.spyOn(workersRepository, 'updateOwn');

    const res = await request(app)
      .patch('/api/v1/worker/availability')
      .set('Authorization', auth)
      .send({ isAvailable: true });

    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('WORKER_NOT_VERIFIED');
    expect(update).not.toHaveBeenCalled();
  });

  it('never exposes CNIC data through the public directory', async () => {
    vi.spyOn(workersRepository, 'search').mockResolvedValue({
      total: 1,
      items: [
        {
          profile_id: IDS.worker,
          full_name: 'Muhammad Bilal',
          avatar_url: null,
          city: 'Lahore',
          skills: ['Pipe fitting'],
          experience_years: 7,
          hourly_rate: 1200,
          service_area: 'Gulberg',
          bio: null,
          is_available: true,
          tevta_certified: true,
          avg_rating: 4.9,
          total_jobs: 120,
          category_ids: [IDS.category],
        },
      ],
    });
    const res = await request(app).get('/api/v1/workers').query({ tevta: 'true', pageSize: 10 });

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ total: 1, page: 1, pageSize: 10 });
    expect(JSON.stringify(res.body)).not.toMatch(/cnic/i);
  });

  it('validates directory filters', async () => {
    const res = await request(app).get('/api/v1/workers').query({ minRating: 9 });
    expect(res.status).toBe(422);
  });
});

describe('bookings', () => {
  it('rejects bookings scheduled in the past', async () => {
    const auth = await loginAs('customer');
    const res = await request(app).post('/api/v1/bookings').set('Authorization', auth).send({
      workerId: IDS.worker,
      categoryId: IDS.category,
      description: 'Kitchen sink is leaking',
      address: 'House 1, Gulberg',
      scheduledAt: '2020-01-01T10:00:00Z',
    });
    expect(res.status).toBe(422);
  });

  it('rejects a category the worker does not offer', async () => {
    const auth = await loginAs('customer');
    vi.spyOn(workersRepository, 'servesCategory').mockResolvedValue(false);
    const insert = vi.spyOn(bookingsRepository, 'insert');
    const res = await request(app).post('/api/v1/bookings').set('Authorization', auth).send({
      workerId: IDS.worker,
      categoryId: IDS.category,
      description: 'Kitchen sink is leaking',
      address: 'House 1, Gulberg',
      scheduledAt: tomorrow(),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    ['customer', { customerId: IDS.customer }],
    ['worker', { workerId: IDS.worker }],
    ['admin', {}],
  ] as const)('scopes the booking list for a %s', async (role, scope) => {
    const auth = await loginAs(role);
    const list = vi
      .spyOn(bookingsRepository, 'list')
      .mockResolvedValue({ rows: [bookingRow()], total: 1 });
    vi.spyOn(bookingsRepository, 'findParties').mockResolvedValue([]);

    const res = await request(app).get('/api/v1/bookings').set('Authorization', auth);

    expect(res.status).toBe(200);
    const filter = list.mock.calls[0]?.[1];
    expect(filter).toMatchObject(scope);
    if (role === 'admin') {
      expect(filter?.customerId).toBeUndefined();
      expect(filter?.workerId).toBeUndefined();
    }
  });

  it('returns 404 (not 403) for a booking the user cannot see', async () => {
    const auth = await loginAs('customer');
    vi.spyOn(bookingsRepository, 'findById').mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/v1/bookings/${IDS.booking}`)
      .set('Authorization', auth);
    expect(res.status).toBe(404);
  });

  it('does not attempt a status change on an invisible booking', async () => {
    const auth = await loginAs('worker');
    vi.spyOn(bookingsRepository, 'findById').mockResolvedValue(null);
    const transition = vi.spyOn(bookingsRepository, 'transition');
    const res = await request(app)
      .post(`/api/v1/bookings/${IDS.booking}/start`)
      .set('Authorization', auth);
    expect(res.status).toBe(404);
    expect(transition).not.toHaveBeenCalled();
  });

  it('requires a final amount to complete a job', async () => {
    const auth = await loginAs('worker');
    const res = await request(app)
      .post(`/api/v1/bookings/${IDS.booking}/complete`)
      .set('Authorization', auth)
      .send({});
    expect(res.status).toBe(422);
  });
});

describe('GET /dashboard', () => {
  it('gives a customer only their own booking summary', async () => {
    const auth = await loginAs('customer');
    const stats = vi
      .spyOn(bookingsRepository, 'statusCounts')
      .mockResolvedValue({ pending: 2, completed: 3 });
    vi.spyOn(bookingsRepository, 'list').mockResolvedValue({ rows: [], total: 0 });
    vi.spyOn(bookingsRepository, 'findParties').mockResolvedValue([]);

    const res = await request(app).get('/api/v1/dashboard').set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(stats).toHaveBeenCalledWith(IDS.customer, 'customer');
    expect(dataOf(res)).toMatchObject({
      role: 'customer',
      totalBookings: 5,
      bookingsByStatus: { pending: 2, completed: 3 },
    });
    expect(dataOf(res).stats).toBeUndefined();
  });

  it('gives a worker their verification state and jobs', async () => {
    const auth = await loginAs('worker');
    vi.spyOn(workersRepository, 'findOwn').mockResolvedValue({
      ...workerRow({ verification_status: 'approved', avg_rating: 4.7, total_jobs: 12 }),
      profile: null,
    });
    vi.spyOn(workersRepository, 'categoryIds').mockResolvedValue([IDS.category]);
    vi.spyOn(bookingsRepository, 'statusCounts').mockResolvedValue({ accepted: 1 });
    vi.spyOn(bookingsRepository, 'list').mockResolvedValue({ rows: [], total: 0 });
    vi.spyOn(bookingsRepository, 'findParties').mockResolvedValue([]);

    const res = await request(app).get('/api/v1/dashboard').set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      role: 'worker',
      verificationStatus: 'approved',
      avgRating: 4.7,
      totalJobs: 12,
      jobsByStatus: { accepted: 1 },
    });
  });
});
