import { api, ApiError } from '@/lib/api';

function mockFetch(body: unknown, status = 200) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response);
}

const lastCall = () => (global.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];

beforeEach(() => jest.clearAllMocks());

describe('api.labs community routes (Phase 8D/8E)', () => {
  it('GETs /api/labs/community', async () => {
    mockFetch([{ id: '1', name: 'Reto', author: 'ana' }]);
    const list = await api.labs.community();
    expect(list[0].author).toBe('ana');
    expect(lastCall()[0]).toBe('/api/labs/community');
  });

  it('GETs /api/labs/community/eligibility', async () => {
    mockFetch({ allowed: false, reason: 'Para subir retos necesitas 300 puntos' });
    const e = await api.labs.communityEligibility();
    expect(e.allowed).toBe(false);
    expect(lastCall()[0]).toBe('/api/labs/community/eligibility');
  });

  it('POSTs the upload as multipart (no JSON content type) to /api/labs/community/review', async () => {
    mockFetch({ jobId: 'job-1', review: { status: 'queued' } });
    const fd = new FormData();
    fd.append('name', 'Reto');
    const res = await api.labs.communityReview(fd);
    expect(res.jobId).toBe('job-1');
    const [url, init] = lastCall();
    expect(url).toBe('/api/labs/community/review');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(fd);
    expect(init.headers).toBeUndefined();
  });

  it('joins a list of validation messages into one error', async () => {
    mockFetch({ statusCode: 400, message: ['points no puede superar 500', 'delivery_mode is required'] }, 400);
    await expect(api.labs.communityReview(new FormData())).rejects.toEqual(
      expect.objectContaining({ status: 400, message: 'points no puede superar 500, delivery_mode is required' }),
    );
  });

  it('surfaces a 403 with the reason from the backend', async () => {
    mockFetch({ statusCode: 403, message: 'Ya tienes 1 reto(s) en revisión; espera a que termine.' }, 403);
    const err = await api.labs.communityReview(new FormData()).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
    expect(err.message).toContain('en revisión');
  });

  it('GETs a review job and POSTs the metadata request', async () => {
    mockFetch({ status: 'running' });
    await api.labs.communityReviewStatus('job-9');
    expect(lastCall()[0]).toBe('/api/labs/community/review/job-9');
    mockFetch({ name: 'x' });
    await api.labs.communityMetadata(new FormData());
    expect(lastCall()[0]).toBe('/api/labs/community/metadata');
  });
});

describe('api.admin template actions (Phase 8C/8E)', () => {
  it('lists every template, disabled ones included', async () => {
    mockFetch([]);
    await api.admin.templates();
    expect(lastCall()[0]).toBe('/api/admin/templates');
  });

  it('disables and enables with PATCH is_active', async () => {
    mockFetch({ id: 't', is_active: false });
    await api.admin.disableTemplate('t');
    expect(lastCall()[0]).toBe('/api/admin/templates/t');
    expect(lastCall()[1].method).toBe('PATCH');
    expect(JSON.parse(String(lastCall()[1].body))).toEqual({ is_active: false });

    mockFetch({ id: 't', is_active: true });
    await api.admin.enableTemplate('t');
    expect(JSON.parse(String(lastCall()[1].body))).toEqual({ is_active: true });
  });

  it('deletes with DELETE', async () => {
    mockFetch({ template_id: 't', removed_files: ['labs/x/'], stopped_instances: 0, already_deleted: false, name: 'x' });
    const res = await api.admin.deleteTemplate('t');
    expect(res.removed_files).toEqual(['labs/x/']);
    expect(lastCall()[0]).toBe('/api/admin/templates/t');
    expect(lastCall()[1].method).toBe('DELETE');
  });
});

describe('Phase 9A/9B routes', () => {
  it('GETs /api/labs/community/mine', async () => {
    mockFetch({ uploaded: 1, max_uploaded: 5, allowed: true, challenges: [] });
    const m = await api.labs.communityMine();
    expect(m.max_uploaded).toBe(5);
    expect(lastCall()[0]).toBe('/api/labs/community/mine');
  });

  it('DELETEs /api/labs/community/{id}, with the id encoded', async () => {
    mockFetch({ template_id: 'a/b' });
    await api.labs.communityDelete('a/b');
    const [url, init] = lastCall();
    expect(url).toBe('/api/labs/community/a%2Fb');
    expect(init.method).toBe('DELETE');
  });

  it('PATCHes /api/auth/me/settings with the JSON body', async () => {
    mockFetch({ id: '1', reduce_motion: true });
    const p = await api.auth.updateSettings({ reduce_motion: true });
    expect(p.reduce_motion).toBe(true);
    const [url, init] = lastCall();
    expect(url).toBe('/api/auth/me/settings');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ reduce_motion: true });
  });
});
