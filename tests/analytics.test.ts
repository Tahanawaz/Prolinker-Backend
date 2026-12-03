import type { AdminAnalytics } from '@prolinker/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { adminRepository } from '../src/modules/admin/admin.repository';
import { dataOf, loginAs } from './helpers';

const app = createApp();
const today = new Date().toISOString();

function stubRows() {
  vi.spyOn(adminRepository, 'analyticsRows').mockResolvedValue({
    profiles: [
      { created_at: today, role: 'customer' },
      { created_at: today, role: 'worker' },
      { created_at: today, role: 'worker' },
      { created_at: '2001-01-01T00:00:00Z', role: 'customer' }, // outside the window
    ],
    bookings: [
      { created_at: today, status: 'completed' },
      { created_at: today, status: 'pending' },
    ],
    payments: [{ paid_at: today, amount: 1000, commission_amount: 100 }],
    workerCategories: [{ category_id: 'c1' }, { category_id: 'c1' }, { category_id: 'c2' }],
    categories: [
      { id: 'c1', name: 'Plumber' },
      { id: 'c2', name: 'Electrician' },
      { id: 'c3', name: 'Painter' },
    ],
    topWorkers: [{ profile_id: 'w1', avg_rating: 4.8, total_jobs: 12 }],
    topProfiles: [{ id: 'w1', full_name: 'Ali Raza', city: 'Lahore' }],
    cities: [{ city: 'Lahore' }, { city: 'Lahore' }, { city: 'Karachi' }],
  } as never);
}

describe('GET /admin/analytics', () => {
  it('returns zero-filled daily series and breakdowns', async () => {
    const auth = await loginAs('admin');
    stubRows();
    const res = await request(app).get('/api/v1/admin/analytics?days=7').set('Authorization', auth);

    expect(res.status).toBe(200);
    const data = dataOf(res) as unknown as AdminAnalytics;
    expect(data.days).toBe(7);
    expect(data.signups).toHaveLength(7);
    const last = data.signups.at(-1);
    expect(last).toMatchObject({ customers: 1, workers: 2 });
    expect(data.signups.slice(0, 6).every((d) => d.customers === 0 && d.workers === 0)).toBe(true);
    expect(data.bookings.at(-1)).toMatchObject({ total: 2, completed: 1 });
    expect(data.revenue.at(-1)).toMatchObject({ gross: 1000, commission: 100 });
    expect(data.workersByCategory.map((c) => [c.name, c.workers])).toEqual([
      ['Plumber', 2],
      ['Electrician', 1],
      ['Painter', 0],
    ]);
    expect(data.topWorkers[0]).toMatchObject({ fullName: 'Ali Raza', avgRating: 4.8 });
    expect(data.usersByCity).toEqual([
      { city: 'Lahore', users: 2 },
      { city: 'Karachi', users: 1 },
    ]);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it.each(['days=3', 'days=500', 'days=abc'])('rejects invalid window %s', async (q) => {
    const auth = await loginAs('admin');
    const res = await request(app).get(`/api/v1/admin/analytics?${q}`).set('Authorization', auth);
    expect(res.status).toBe(422);
  });
});
