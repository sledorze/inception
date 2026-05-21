import type { APIRequestContext } from '@playwright/test'
import { loginViaApi } from './auth.ts'

/** Log in as the admin user and return the auth token. */
export async function loginAsAdmin(request: APIRequestContext): Promise<string> {
  return loginViaApi(request, 'admin', 'adminpass')
}
