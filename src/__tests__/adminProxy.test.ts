// @vitest-environment node

import { createServerClient } from '@supabase/ssr';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '@/proxy';

vi.mock('@supabase/ssr', () => ({ createServerClient: vi.fn() }));

const getClaims = vi.fn();
const rpc = vi.fn();

describe('admin route proxy', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getClaims.mockResolvedValue({ data: { claims: { sub: 'account-id' } } });
    rpc.mockResolvedValue({ data: true, error: null });
    vi.mocked(createServerClient).mockImplementation(() => ({ auth: { getClaims }, rpc }) as unknown as ReturnType<typeof createServerClient>);
  });

  it('forwards the same nonce policy to the login page renderer and to the browser', async () => {
    getClaims.mockResolvedValue({ data: null });
    const response = await proxy(new NextRequest('https://example.test/?login=true&redirectTo=%2Fadmin'));

    const nonce = response.headers.get('x-middleware-request-x-nonce');
    const policy = response.headers.get('content-security-policy');
    expect(nonce).toBeTruthy();
    expect(policy).toContain(`'nonce-${nonce}'`);
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
  });

  it('forwards the policy and updated cookie when an admin session is renewed', async () => {
    vi.mocked(createServerClient).mockImplementation((_url, _key, { cookies }) => ({
      auth: {
        async getClaims() {
          await cookies.setAll?.([{ name: 'sb-test-auth-token', value: 'renewed', options: {} }], {
            'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
          });
          return getClaims();
        },
      },
      rpc,
    }) as unknown as ReturnType<typeof createServerClient>);
    const response = await proxy(new NextRequest('https://example.test/admin', {
      headers: { cookie: 'sb-test-auth-token=previous; preference=compact' },
    }));

    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('is_admin');
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(response.headers.get('content-security-policy'));
    expect(response.headers.get('x-middleware-request-cookie')).toBe('sb-test-auth-token=renewed; preference=compact');
    expect(response.cookies.get('sb-test-auth-token')).toMatchObject({ value: 'renewed', httpOnly: true });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('still redirects a signed-in account without administrative permission', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const response = await proxy(new NextRequest('https://example.test/admin'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://example.test/?admin=unauthorized');
  });
});
