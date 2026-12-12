import { describe, it, expect, beforeEach } from 'vitest';
import { env } from '../../src/lib/server/env';
import {
	cleanOverrides,
	instanceSettings,
	isAdmin,
	readOverrides,
	saveOverrides
} from '../../src/lib/server/instance';
import type { DB } from '../../src/lib/server/db';
import { makeDb } from './helpers';

let db: DB;
beforeEach(() => {
	db = makeDb();
	env.allowSignup = true;
	env.demoEnabled = true;
	env.google = { clientId: 'id', clientSecret: 'secret' };
	env.github = null;
	env.smtpUrl = 'smtp://localhost:1025';
	env.adminEmails = ['boss@example.com'];
});

describe('instance settings', () => {
	it('follows env when nothing is stored', () => {
		expect(instanceSettings(db)).toEqual({
			allowSignup: true,
			demoEnabled: true,
			google: true,
			github: false,
			email: true
		});
	});

	it('applies overrides and can turn off what env set up', () => {
		saveOverrides({ allowSignup: false, google: false, email: false }, db);
		expect(instanceSettings(db)).toMatchObject({ allowSignup: false, google: false, email: false });
	});

	it("can't turn on a feature env didn't configure", () => {
		saveOverrides({ github: true }, db);
		expect(instanceSettings(db).github).toBe(false);
	});

	it('drops overrides equal to the env default and ignores unknown keys', () => {
		saveOverrides({ demoEnabled: false, bogus: true, allowSignup: 'no' }, db);
		expect(readOverrides(db)).toEqual({ demoEnabled: false });
		saveOverrides({ demoEnabled: true }, db);
		expect(readOverrides(db)).toEqual({});
		expect(cleanOverrides([true])).toEqual({});
	});
});

describe('isAdmin', () => {
	it('matches APP_ADMIN_EMAILS case-insensitively, never guests', () => {
		expect(isAdmin({ email: 'Boss@Example.com' })).toBe(true);
		expect(isAdmin({ email: 'boss@example.com', isGuest: true })).toBe(false);
		expect(isAdmin({ email: 'someone@example.com' })).toBe(false);
		expect(isAdmin(null)).toBe(false);
	});
});
