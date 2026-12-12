// Whether the signed-in user can open /admin. The server decides (APP_ADMIN_EMAILS); we ask once per user.
export interface InstanceSettings {
	allowSignup: boolean;
	demoEnabled: boolean;
	google: boolean;
	github: boolean;
	email: boolean;
}
export interface AdminSettingsResponse {
	settings: InstanceSettings;
	env: InstanceSettings;
	overrides: Partial<InstanceSettings>;
}

export const admin = $state({ userId: null as string | null, isAdmin: false });

export async function checkAdmin(userId: string | null | undefined): Promise<boolean> {
	if (!userId) return false;
	if (admin.userId === userId) return admin.isAdmin;
	try {
		const r = await fetch('/api/admin/settings');
		admin.userId = userId;
		admin.isAdmin = r.ok;
	} catch {
		/* offline: try again next time */
	}
	return admin.isAdmin;
}
