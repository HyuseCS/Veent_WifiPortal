import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireOwner = vi.fn();
const getAccount = vi.fn();
const extendAccessAndBindDevice = vi.fn();
const info = vi.fn();

vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$lib/server/db', () => ({ db: {} }));
vi.mock('$lib/server/network', () => ({ network: {} }));
vi.mock('$lib/server/email', () => ({ mailer: {} }));
vi.mock('$lib/server/emailRateLimit', () => ({ checkAdminEmailLimit: vi.fn() }));
vi.mock('$lib/server/emails/wipe-code', () => ({ wipeCodeEmail: vi.fn() }));
vi.mock('$lib/server/wipe-verification', () => ({
	issueWipeCode: vi.fn(),
	consumeWipeCode: vi.fn()
}));
vi.mock('$lib/server/queries', () => ({ listUsers: vi.fn() }));
vi.mock('$lib/server/auth-guard', () => ({
	requireOwner: (...a: unknown[]) => requireOwner(...a)
}));
vi.mock('$lib/server/logger', () => ({
	logger: () => ({ info, warn: vi.fn(), error: vi.fn() })
}));
vi.mock('@veent/core', () => ({
	setBlocked: vi.fn(),
	revokeUserSessions: vi.fn(),
	deleteCustomers: vi.fn(),
	wipeCustomers: vi.fn(),
	STAFF_ROLE: { owner: 'owner' },
	getAccount: (...a: unknown[]) => getAccount(...a),
	extendAccessAndBindDevice: (...a: unknown[]) => extendAccessAndBindDevice(...a)
}));

const { actions } = await import('./+page.server');

function allowWifiEvent(fields: Record<string, string> = {}) {
	const form = new FormData();
	for (const [k, v] of Object.entries({ userId: 'cust-1', mac: 'AA:BB:CC:DD:EE:FF', ...fields })) {
		form.set(k, v);
	}
	return {
		request: new Request('http://localhost/users?/allowWifi', { method: 'POST', body: form }),
		locals: { user: { id: 'owner-1' } }
	} as unknown as Parameters<typeof actions.allowWifi>[0];
}

beforeEach(() => {
	vi.clearAllMocks();
	requireOwner.mockResolvedValue(null);
	getAccount.mockResolvedValue({ blocked: false });
	extendAccessAndBindDevice.mockResolvedValue({ ok: true });
});

describe('?/allowWifi in production', () => {
	it('grants 60 minutes to the given MAC when an owner asks', async () => {
		const res = await actions.allowWifi(allowWifiEvent());
		expect(res).toEqual({ ok: true, action: 'allowWifi', minutes: 60 });
		expect(extendAccessAndBindDevice).toHaveBeenCalledWith(
			{},
			{},
			{ userId: 'cust-1', macAddress: 'AA:BB:CC:DD:EE:FF', durationMinutes: 60 }
		);
	});

	it('records which staff member gave the grant', async () => {
		await actions.allowWifi(allowWifiEvent());
		expect(info).toHaveBeenCalledWith(expect.stringContaining('owner-1'));
		expect(info).toHaveBeenCalledWith(expect.stringContaining('cust-1'));
	});

	it('refuses a non-owner without granting', async () => {
		const denied = { status: 403, data: { error: 'nope' } };
		requireOwner.mockResolvedValue(denied);
		const res = await actions.allowWifi(allowWifiEvent());
		expect(res).toBe(denied);
		expect(requireOwner).toHaveBeenCalledWith('owner-1', expect.any(String));
		expect(extendAccessAndBindDevice).not.toHaveBeenCalled();
	});

	it('refuses a blocked customer without granting', async () => {
		getAccount.mockResolvedValue({ blocked: true });
		const res = await actions.allowWifi(allowWifiEvent());
		expect(res).toMatchObject({ status: 400 });
		expect(extendAccessAndBindDevice).not.toHaveBeenCalled();
	});

	it('refuses a missing customer account without granting', async () => {
		getAccount.mockResolvedValue(null);
		const res = await actions.allowWifi(allowWifiEvent());
		expect(res).toMatchObject({ status: 400 });
		expect(extendAccessAndBindDevice).not.toHaveBeenCalled();
	});

	it('refuses a malformed MAC without granting', async () => {
		const res = await actions.allowWifi(allowWifiEvent({ mac: 'not-a-mac' }));
		expect(res).toMatchObject({ status: 400 });
		expect(extendAccessAndBindDevice).not.toHaveBeenCalled();
	});
});
