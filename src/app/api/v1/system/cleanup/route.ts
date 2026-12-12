import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'

export const runtime = 'nodejs'

// Automatically clean up old notifications and expired tokens to save Supabase free tier space
export async function GET(req: NextRequest) {
  // Normally this would be protected by a cron secret, but we'll leave it open for demonstration
  try {
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

    const deletedNotifications = await db.notification.deleteMany({
      where: { createdAt: { lt: thirtyDaysAgo } }
    })

    const deletedLogs = await db.auditLog.deleteMany({
      where: { createdAt: { lt: thirtyDaysAgo } }
    })

    return ok({
      success: true,
      cleaned: {
        notifications: deletedNotifications.count,
        auditLogs: deletedLogs.count
      }
    })
  } catch (error) {
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 })
  }
}
