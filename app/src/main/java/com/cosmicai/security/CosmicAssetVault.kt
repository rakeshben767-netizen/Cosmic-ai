package com.cosmicai.security

import android.content.Context
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * COSMIC AI — Encrypted & HMAC-authenticated in-memory Web Asset Vault.
 * Decrypts cosmic/cosmic_vault.dat only after HMAC-SHA256 verification passes,
 * preventing MT Manager / archive editors from viewing or tampering with main web files.
 */
object CosmicAssetVault {
    private const val VAULT_ASSET_PATH = "cosmic/cosmic_vault.dat"
    private const val EXPECTED_VERSION: Byte = 0x01
    private val EXPECTED_MAGIC = byteArrayOf(0x43, 0x53, 0x4D, 0x56) // "CSMV"

    private val MASK = intArrayOf(0x5A, 0xA3, 0xC7, 0x1E, 0x89, 0x4D, 0xF2, 0x36)

    private val ENC_A = intArrayOf(
        0x4F, 0x92, 0x31, 0xD8, 0x67, 0x14, 0xAB, 0x5C,
        0x90, 0x2F, 0xE4, 0x73, 0x18, 0xC6, 0x55, 0xA1,
        0x3D, 0x84, 0x0B, 0x6E, 0xF1, 0x42, 0x79, 0xD0,
        0x26, 0xB8, 0x47, 0x9F, 0xC3, 0x15, 0x6A, 0xE8
    )

    private val ENC_B = intArrayOf(
        0x8C, 0x17, 0x5B, 0x64, 0x3F, 0x71, 0x20, 0x9E,
        0x41, 0xEB, 0x72, 0x0C, 0xD5, 0x28, 0x63, 0x49,
        0x9A, 0x05, 0xDE, 0x37, 0x54, 0x8F, 0x1C, 0x62,
        0xBB, 0x30, 0xA9, 0x56, 0x11, 0xE7, 0x84, 0x2D
    )

    private val MAC_A = intArrayOf(
        0x71, 0xE5, 0x28, 0x9C, 0x43, 0xBA, 0x16, 0x6F,
        0x0E, 0x93, 0xD4, 0x51, 0x8A, 0x27, 0xC0, 0x4B,
        0x65, 0x1F, 0xA8, 0x32, 0xDE, 0x74, 0x09, 0x86,
        0xB2, 0x4C, 0x7D, 0x19, 0xE1, 0x53, 0x9A, 0x24
    )

    private val MAC_B = intArrayOf(
        0xA4, 0x3B, 0x9E, 0x07, 0x6C, 0x58, 0xD1, 0x22,
        0x47, 0xC9, 0x15, 0x83, 0x3F, 0xA6, 0x70, 0x1D,
        0x92, 0x68, 0x4B, 0xE5, 0x21, 0x0F, 0xBD, 0x74,
        0x5E, 0x82, 0x39, 0xC4, 0x17, 0x9A, 0x60, 0xF3
    )

    @Volatile
    private var unlockedEntries: Map<String, ByteArray>? = null

    @Volatile
    private var vaultTampered = false

    private val lock = Any()

    private fun unmaskKey(partA: IntArray, partB: IntArray): ByteArray {
        val out = ByteArray(partA.size)
        for (i in partA.indices) {
            out[i] = ((partA[i] xor partB[i] xor MASK[i % MASK.size]) and 0xFF).toByte()
        }
        return out
    }

    fun verifyIntegrity(context: Context): Boolean {
        if (vaultTampered) return false
        unlockedEntries?.let { return it.containsKey("index.html") }

        synchronized(lock) {
            if (vaultTampered) return false
            unlockedEntries?.let { return it.containsKey("index.html") }

            return try {
                val rawBytes = context.assets.open(VAULT_ASSET_PATH).use { it.readBytes() }
                // Minimum: 4 magic + 1 version + 16 iv + 16 cipher block + 32 hmac = 69 bytes
                if (rawBytes.size < 69) {
                    vaultTampered = true
                    return false
                }

                for (i in 0 until 4) {
                    if (rawBytes[i] != EXPECTED_MAGIC[i]) {
                        vaultTampered = true
                        return false
                    }
                }
                if (rawBytes[4] != EXPECTED_VERSION) {
                    vaultTampered = true
                    return false
                }

                val signedLen = rawBytes.size - 32
                val signedRegion = rawBytes.copyOfRange(0, signedLen)
                val expectedMac = rawBytes.copyOfRange(signedLen, rawBytes.size)

                val macKey = unmaskKey(MAC_A, MAC_B)
                val mac = Mac.getInstance("HmacSHA256").apply {
                    init(SecretKeySpec(macKey, "HmacSHA256"))
                }
                val computedMac = mac.doFinal(signedRegion)
                if (!MessageDigest.isEqual(computedMac, expectedMac)) {
                    vaultTampered = true
                    return false
                }

                val iv = rawBytes.copyOfRange(5, 21)
                val ciphertext = rawBytes.copyOfRange(21, signedLen)
                val encKey = unmaskKey(ENC_A, ENC_B)
                val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding").apply {
                    init(Cipher.DECRYPT_MODE, SecretKeySpec(encKey, "AES"), IvParameterSpec(iv))
                }
                val plaintext = cipher.doFinal(ciphertext)

                val bb = ByteBuffer.wrap(plaintext).order(ByteOrder.BIG_ENDIAN)
                if (bb.remaining() < 4) {
                    vaultTampered = true
                    return false
                }
                val entryCount = bb.int
                if (entryCount <= 0 || entryCount > 5000) {
                    vaultTampered = true
                    return false
                }

                val map = HashMap<String, ByteArray>(entryCount * 2)
                for (i in 0 until entryCount) {
                    if (bb.remaining() < 4) {
                        vaultTampered = true
                        return false
                    }
                    val pathLen = bb.int
                    if (pathLen <= 0 || pathLen > 1024 || pathLen > bb.remaining()) {
                        vaultTampered = true
                        return false
                    }
                    val pathBytes = ByteArray(pathLen)
                    bb.get(pathBytes)
                    val relPath = String(pathBytes, Charsets.UTF_8)

                    if (bb.remaining() < 4) {
                        vaultTampered = true
                        return false
                    }
                    val dataLen = bb.int
                    if (dataLen < 0 || dataLen > bb.remaining()) {
                        vaultTampered = true
                        return false
                    }
                    val dataBytes = ByteArray(dataLen)
                    bb.get(dataBytes)
                    map[relPath] = dataBytes
                }

                if (!map.containsKey("index.html")) {
                    vaultTampered = true
                    return false
                }

                unlockedEntries = map
                true
            } catch (_: Exception) {
                vaultTampered = true
                false
            }
        }
    }

    fun openStream(context: Context, cleanPath: String): InputStream? {
        if (!verifyIntegrity(context)) {
            return null
        }
        val normalized = cleanPath.trimStart('/')
        val data = unlockedEntries?.get(normalized) ?: return null
        return ByteArrayInputStream(data)
    }
}
