// Small per-device display preferences, remembered in localStorage.

const SHOW_PRIORITY = 'app:showPriority';

function read(key: string): boolean {
	try {
		return localStorage.getItem(key) === '1';
	} catch {
		return false;
	}
}
function write(key: string, on: boolean) {
	try {
		if (on) localStorage.setItem(key, '1');
		else localStorage.removeItem(key);
	} catch {
		/* storage unavailable */
	}
}

export const prefs = $state({
	/** Priority (low / normal / high) is hidden until the user turns it on (PRD Phase 2). */
	showPriority: typeof localStorage === 'undefined' ? false : read(SHOW_PRIORITY)
});

export function setShowPriority(on: boolean) {
	prefs.showPriority = on;
	write(SHOW_PRIORITY, on);
}
