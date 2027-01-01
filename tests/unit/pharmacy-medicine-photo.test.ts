import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'

const inv = readFileSync('src/components/app/pharmacy/inventory.tsx', 'utf8')
const route = readFileSync('src/app/api/v1/medicines/[id]/image/route.ts', 'utf8')

describe('pharmacy medicine photo upload', () => {
  it('pharmacy inventory card has photo add/change option', () => {
    expect(inv).toContain('openPhotoPicker')
    expect(inv).toContain("t('pro3.pharm.addPhoto')")
    expect(inv).toContain('accept="image/png,image/jpeg,image/webp"')
    expect(inv).toContain('/image`')
  })
  it('photo shows on pharmacy card via MedicineImage', () => {
    expect(inv).toContain('inv.medicine.imageUrl')
    expect(inv).toContain('<MedicineImage')
  })
  it('upload stores privately (Backblaze) and serves via signed redirect', () => {
    expect(route).toContain('putPrivateObject')
    expect(route).toContain('getSignedReadUrl')
    expect(route).toContain('export const GET')
    expect(route).not.toContain('putPublicObject')
  })
})
