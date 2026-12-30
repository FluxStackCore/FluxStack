'use server'
import { actionGuard } from '@server/auth/action'

export async function leave() {
  await actionGuard().logout()
}
