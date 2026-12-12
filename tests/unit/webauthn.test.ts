import { describe, expect, it } from 'vitest'
import crypto from 'crypto'
import {
  webauthnConfig, verifyRegistration, verifyAuthentication, parseAuthData,
  decodeCbor, coseToJwk, b64url, newChallenge, storeChallenge, consumeChallenge,
} from '@/lib/webauthn'

// Build a real ES256 credential + ceremonies in-test: the verifier must
// accept genuine signatures and reject tampered ones (no fake verification).

const cfg = { rpId: 'swasth.in', origins: ['https://swasth.in'], rpName: 'Swasth Admin' }
const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
const jwk = publicKey.export({ format: 'jwk' }) as Record<string, string>
const credentialId = crypto.randomBytes(32)

function cborHead(major: number, arg: number): Buffer {
  if (arg < 24) return Buffer.from([(major << 5) | arg])
  if (arg < 256) return Buffer.from([(major << 5) | 24, arg])
  const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(arg, 1); return b
}
function cborInt(n: number): Buffer {
  return n >= 0 ? cborHead(0, n) : cborHead(1, -1 - n)
}
function cborBytes(b: Buffer): Buffer {
  return Buffer.concat([cborHead(2, b.length), b])
}
function cborText(s: string): Buffer {
  const b = Buffer.from(s); return Buffer.concat([cborHead(3, b.length), b])
}
function cborMap(entries: Array<[Buffer, Buffer]>): Buffer {
  return Buffer.concat([cborHead(5, entries.length), ...entries.flatMap(([k, v]) => [k, v])])
}

function coseKey(): Buffer {
  return cborMap([
    [cborInt(1), cborInt(2)],
    [cborInt(3), cborInt(-7)],
    [cborInt(-1), cborInt(1)],
    [cborInt(-2), cborBytes(Buffer.from(jwk.x, 'base64url'))],
    [cborInt(-3), cborBytes(Buffer.from(jwk.y, 'base64url'))],
  ])
}

function authData(flags: number, signCount: number, attested: boolean): Buffer {
  const rpHash = crypto.createHash('sha256').update(cfg.rpId).digest()
  const head = Buffer.alloc(37)
  rpHash.copy(head, 0); head[32] = flags; head.writeUInt32BE(signCount, 33)
  if (!attested) return head
  const credLen = Buffer.alloc(2); credLen.writeUInt16BE(credentialId.length)
  return Buffer.concat([head, Buffer.alloc(16), credLen, credentialId, coseKey()])
}

function clientData(type: string, challenge: string, origin = 'https://swasth.in'): Buffer {
  return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
}

describe('webauthn config (env-gated fail-closed)', () => {
  it('requires RP id + https origin', () => {
    expect(webauthnConfig({})).toBeNull()
    expect(webauthnConfig({ WEBAUTHN_RP_ID: 'swasth.in' })).toBeNull()
    expect(webauthnConfig({ WEBAUTHN_RP_ID: 'swasth.in', WEBAUTHN_ORIGIN: 'http://evil.com' })).toBeNull()
    expect(webauthnConfig({ WEBAUTHN_RP_ID: 'swasth.in', WEBAUTHN_ORIGIN: 'https://swasth.in' })).not.toBeNull()
  })
})

describe('webauthn registration (attestation none)', () => {
  const challenge = newChallenge()
  const attestation = cborMap([
    [cborText('fmt'), cborText('none')],
    [cborText('attStmt'), cborMap([])],
    [cborText('authData'), cborBytes(authData(0x45, 0, true))], // UP|UV|AT
  ])
  it('accepts a genuine registration and extracts the COSE key', () => {
    const reg = verifyRegistration({ cfg, expectedChallenge: challenge, clientDataJSON: clientData('webauthn.create', challenge), attestationObject: attestation })
    expect(reg.credentialId).toBe(b64url(credentialId))
    expect(reg.publicKeyJwk).toMatchObject({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y })
  })
  it('rejects wrong challenge, wrong origin, packed attestation, missing UV', () => {
    expect(() => verifyRegistration({ cfg, expectedChallenge: 'other', clientDataJSON: clientData('webauthn.create', challenge), attestationObject: attestation })).toThrow()
    expect(() => verifyRegistration({ cfg, expectedChallenge: challenge, clientDataJSON: clientData('webauthn.create', challenge, 'https://evil.com'), attestationObject: attestation })).toThrow()
    const packed = cborMap([[cborText('fmt'), cborText('packed')], [cborText('authData'), cborBytes(authData(0x45, 0, true))]])
    expect(() => verifyRegistration({ cfg, expectedChallenge: challenge, clientDataJSON: clientData('webauthn.create', challenge), attestationObject: packed })).toThrow()
    const noUv = cborMap([[cborText('fmt'), cborText('none')], [cborText('authData'), cborBytes(authData(0x41, 0, true))]])
    expect(() => verifyRegistration({ cfg, expectedChallenge: challenge, clientDataJSON: clientData('webauthn.create', challenge), attestationObject: noUv })).toThrow()
  })
})

describe('webauthn authentication (real signature)', () => {
  function assertion(challenge: string, signCount: number, tamper = false) {
    const cd = clientData('webauthn.get', challenge)
    const ad = authData(0x05, signCount, false) // UP|UV
    const signed = Buffer.concat([ad, crypto.createHash('sha256').update(cd).digest()])
    const signature = crypto.sign('sha256', signed, { key: privateKey, dsaEncoding: 'der' })
    if (tamper) signature[signature.length - 1] ^= 0xff
    return { cd, ad, signature }
  }
  it('accepts a genuine assertion, returns new signCount', () => {
    const challenge = newChallenge()
    const { cd, ad, signature } = assertion(challenge, 7)
    const out = verifyAuthentication({ cfg, expectedChallenge: challenge, clientDataJSON: cd, authenticatorData: ad, signature, storedPublicKeyJwk: jwk, storedSignCount: 6 })
    expect(out.signCount).toBe(7)
  })
  it('rejects tampered signature and cloned-authenticator signCount', () => {
    const challenge = newChallenge()
    const bad = assertion(challenge, 7, true)
    expect(() => verifyAuthentication({ cfg, expectedChallenge: challenge, clientDataJSON: bad.cd, authenticatorData: bad.ad, signature: bad.signature, storedPublicKeyJwk: jwk, storedSignCount: 6 })).toThrow()
    const clone = assertion(challenge, 6)
    expect(() => verifyAuthentication({ cfg, expectedChallenge: challenge, clientDataJSON: clone.cd, authenticatorData: clone.ad, signature: clone.signature, storedPublicKeyJwk: jwk, storedSignCount: 6 })).toThrow()
  })
  it('challenge store is single-use', async () => {
    const challenge = newChallenge()
    await storeChallenge('user1', 'authenticate', challenge)
    expect(await consumeChallenge('user1', 'authenticate')).toBe(challenge)
    expect(await consumeChallenge('user1', 'authenticate')).toBeNull()
  })
})

describe('cbor/cose primitives', () => {
  it('round-trips the COSE key and authData', () => {
    expect(coseToJwk(coseKey())).toMatchObject({ x: jwk.x, y: jwk.y })
    const parsed = parseAuthData(authData(0x45, 3, true))
    expect(parsed.signCount).toBe(3)
    expect(parsed.userVerified).toBe(true)
    expect(decodeCbor(cborMap([[cborText('a'), cborInt(-7)]])).value).toBeInstanceOf(Map)
  })
})
