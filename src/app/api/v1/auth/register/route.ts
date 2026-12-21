// POST /api/v1/auth/register — patient-only registration (owner rule
// 2026-12-21: /register is patients only; partners apply via
// /partner-apply and log in after admin approval). The handler itself
// lives in ../route.ts (POST /api/v1/auth, kept for existing callers);
// this route exists because the patient register screen posts here —
// without it the request 404s and no patient can sign up.
import { POST as registerPatient } from '../route'

export const runtime = 'nodejs'
export const POST = registerPatient
