import { json } from '@sveltejs/kit';
import { publicConfig } from '#lib/server/env.ts';
import { instanceSettings } from '#lib/server/instance.ts';
export const GET = () => json(publicConfig(instanceSettings()));
