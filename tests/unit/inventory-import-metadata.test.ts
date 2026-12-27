import { describe, it, expect } from 'vitest'
import {
  detectImportMode,
  medicineEnrichmentUpdate,
  newMedicineData,
  parseMedicineMetadata,
} from '@/lib/inventory-import'

describe('parseMedicineMetadata', () => {
  it('parses a valid Schedule H row', () => {
    const { metadata, errors } = parseMedicineMetadata({
      genericName: ' Azithromycin ',
      strength: '500mg',
      prescriptionRequired: 'true',
      schedule: 'Schedule H',
    })
    expect(errors).toEqual([])
    expect(metadata).toEqual({
      genericName: 'Azithromycin',
      strength: '500mg',
      prescriptionRequired: true,
      schedule: 'H',
    })
  })

  it('parses a valid OTC row (yes/no/1/0 booleans accepted)', () => {
    const { metadata, errors } = parseMedicineMetadata({
      genericName: 'Paracetamol',
      prescriptionRequired: 'no',
      schedule: 'otc',
    })
    expect(errors).toEqual([])
    expect(metadata.prescriptionRequired).toBe(false)
    expect(metadata.schedule).toBe('OTC')
    expect(parseMedicineMetadata({ prescriptionRequired: '1' }).metadata.prescriptionRequired).toBe(true)
    expect(parseMedicineMetadata({ prescriptionRequired: '0' }).metadata.prescriptionRequired).toBe(false)
    expect(parseMedicineMetadata({ schedule: 'schedule-h1' }).metadata.schedule).toBe('H1')
    expect(parseMedicineMetadata({ schedule: 'Schedule X' }).metadata.schedule).toBe('X')
  })

  it('rejects H/H1/X with prescriptionRequired=false (fail closed)', () => {
    for (const schedule of ['H', 'H1', 'X']) {
      const { errors } = parseMedicineMetadata({ schedule, prescriptionRequired: 'false' })
      expect(errors.length).toBeGreaterThan(0)
    }
  })

  it('rejects OTC with prescriptionRequired=true', () => {
    const { errors } = parseMedicineMetadata({ schedule: 'OTC', prescriptionRequired: 'yes' })
    expect(errors.length).toBeGreaterThan(0)
  })

  it('rejects a bad schedule and a bad boolean', () => {
    expect(parseMedicineMetadata({ schedule: 'Schedule C' }).errors.length).toBeGreaterThan(0)
    expect(parseMedicineMetadata({ schedule: 'banana' }).errors.length).toBeGreaterThan(0)
    expect(parseMedicineMetadata({ prescriptionRequired: 'maybe' }).errors.length).toBeGreaterThan(0)
  })

  it('empty cells are simply not provided; over-long text errors', () => {
    expect(parseMedicineMetadata({ genericName: '  ', schedule: '' })).toEqual({ metadata: {}, errors: [] })
    expect(parseMedicineMetadata({ composition: 'x'.repeat(201) }).errors.length).toBeGreaterThan(0)
  })
})

describe('newMedicineData', () => {
  it('no metadata => fail-closed Rx creation', () => {
    expect(newMedicineData('MysteryMed', {})).toEqual({
      name: 'MysteryMed',
      prescriptionRequired: true,
      schedule: null,
    })
  })

  it('H schedule forces prescriptionRequired=true even when omitted', () => {
    const data = newMedicineData('Azithral 500', { schedule: 'H' })
    expect(data.prescriptionRequired).toBe(true)
    expect(data.schedule).toBe('H')
  })

  it('OTC schedule creates a genuinely ungated medicine', () => {
    const data = newMedicineData('Crocin 500mg', { schedule: 'OTC', genericName: 'Paracetamol' })
    expect(data.prescriptionRequired).toBe(false)
    expect(data.schedule).toBe('OTC')
    expect(data.genericName).toBe('Paracetamol')
  })

  it('explicit prescriptionRequired without schedule is honoured', () => {
    expect(newMedicineData('A', { prescriptionRequired: false }).prescriptionRequired).toBe(false)
    expect(newMedicineData('A', { prescriptionRequired: true }).schedule).toBeNull()
  })
})

describe('medicineEnrichmentUpdate', () => {
  const legacy = {
    genericName: null, composition: null, manufacturer: null, strength: null,
    form: null, packSize: null, category: null,
    prescriptionRequired: false, schedule: null,
  }

  it('fills empty fields and sets schedule/Rx on a legacy name-only row', () => {
    const update = medicineEnrichmentUpdate(legacy, {
      genericName: 'Paracetamol', strength: '500mg',
      prescriptionRequired: false, schedule: 'OTC',
    })
    expect(update).toEqual({
      genericName: 'Paracetamol', strength: '500mg',
      schedule: 'OTC', prescriptionRequired: false,
    })
  })

  it('legacy row enriched to H gets prescriptionRequired=true', () => {
    const update = medicineEnrichmentUpdate(legacy, { schedule: 'H' })
    expect(update).toEqual({ schedule: 'H', prescriptionRequired: true })
  })

  it('never overwrites non-empty text fields', () => {
    const update = medicineEnrichmentUpdate(
      { ...legacy, genericName: 'Existing', schedule: 'H', prescriptionRequired: true },
      { genericName: 'Other', strength: '250mg' },
    )
    expect(update).toEqual({ strength: '250mg' })
  })

  it('never downgrades an existing H/Rx medicine', () => {
    const update = medicineEnrichmentUpdate(
      { ...legacy, schedule: 'H', prescriptionRequired: true },
      { schedule: 'OTC', prescriptionRequired: false },
    )
    expect(update).toEqual({})
  })

  it('no metadata => empty update', () => {
    expect(medicineEnrichmentUpdate(legacy, {})).toEqual({})
  })
})

describe('detectImportMode', () => {
  const inventory = ['medicineName', 'batchNumber', 'expiryDate', 'quantity', 'mrp', 'sellingPrice']

  it('full inventory header (metadata columns optional) => inventory', () => {
    expect(detectImportMode(inventory)).toEqual({ mode: 'inventory' })
    expect(detectImportMode([...inventory, 'schedule', 'prescriptionRequired'])).toEqual({ mode: 'inventory' })
    expect(detectImportMode(inventory.map((c) => c.toUpperCase()))).toEqual({ mode: 'inventory' })
  })

  it('medicineName + metadata only => metadata mode (no inventory writes)', () => {
    expect(detectImportMode(['medicineName', 'genericName', 'schedule', 'prescriptionRequired']))
      .toEqual({ mode: 'metadata' })
    expect(detectImportMode([' MedicineName ', 'strength'])).toEqual({ mode: 'metadata' })
  })

  it('mixed or incomplete headers are invalid', () => {
    // Some but not all inventory columns.
    expect(detectImportMode(['medicineName', 'quantity', 'schedule']).mode).toBe('invalid')
    expect(detectImportMode(['medicineName', 'batchNumber', 'expiryDate', 'quantity', 'mrp']).mode).toBe('invalid')
    // Name alone: nothing to import.
    expect(detectImportMode(['medicineName']).mode).toBe('invalid')
    // No medicineName at all.
    expect(detectImportMode(['schedule', 'genericName']).mode).toBe('invalid')
    expect(detectImportMode([]).mode).toBe('invalid')
  })
})
