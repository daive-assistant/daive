import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  type ScryptOptions,
  scrypt,
  timingSafeEqual,
} from "node:crypto"

/**
 * How the vault is sealed. A random key seals its content; my passphrase only wraps that key, so a
 * second way to open the vault (a passkey) would wrap it too, with nothing to seal again.
 */

export interface Sealed {
  readonly nonce: string
  readonly tag: string
  readonly data: string
}

export interface Kdf {
  readonly name: "scrypt"
  readonly N: number
  readonly r: number
  readonly p: number
  readonly salt: string
}

export const KEY_BYTES = 32

/** What a guess costs: about 130 MB and half a second on a laptop. */
export const KDF_COST = { N: 2 ** 17, r: 8, p: 1 } as const

/** The most a vault file may ask of this machine: past it, the file is not one Daive wrote. */
const MAX_N = 2 ** 20

export const newKdf = (cost: { N: number; r: number; p: number } = KDF_COST): Kdf => ({
  name: "scrypt",
  ...cost,
  salt: randomBytes(16).toString("base64"),
})

export const deriveKey = (phrase: string, kdf: Kdf): Promise<Buffer> => {
  if (kdf.N > MAX_N || kdf.r > 16 || kdf.p > 4) {
    return Promise.reject(new Error("The vault asks too much of this machine to be opened."))
  }
  const options: ScryptOptions = {
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    // What scrypt takes (128 · r · (N + p + 2)), with room to spare.
    maxmem: 256 * kdf.r * (kdf.N + kdf.p + 2),
  }
  return new Promise((done, failed) =>
    scrypt(
      phrase.normalize("NFKC"),
      Buffer.from(kdf.salt, "base64"),
      KEY_BYTES,
      options,
      (error, key) => (error === null ? done(key) : failed(error)),
    ),
  )
}

/** `purpose` is bound to what is sealed: one part of the file cannot stand for another. */
export const seal = (key: Buffer, purpose: string, clear: Buffer): Sealed => {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 })
  cipher.setAAD(Buffer.from(purpose, "utf8"))
  const data = Buffer.concat([cipher.update(clear), cipher.final()])
  return {
    nonce: nonce.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  }
}

/** `null` when the key is not the one it was sealed with, or when it was changed since. */
export const unseal = (key: Buffer, purpose: string, sealed: Sealed): Buffer | null => {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.nonce, "base64"), {
      authTagLength: 16,
    })
    decipher.setAAD(Buffer.from(purpose, "utf8"))
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"))
    return Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()])
  } catch {
    return null
  }
}

export const sameKey = (a: Buffer, b: Buffer): boolean =>
  a.length === b.length && timingSafeEqual(a, b)
