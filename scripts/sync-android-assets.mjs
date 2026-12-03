import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const MAIN_ASSETS_DIR = path.join(ROOT_DIR, 'app', 'src', 'main', 'assets', 'cosmic');
const FLAVORS = ['user', 'admin'];

const VAULT_MAGIC = Buffer.from('CSMV', 'ascii');
const VAULT_VERSION = 0x01;

// Split XOR-masked 256-bit AES & HMAC keys (synchronized byte-for-byte with CosmicAssetVault.kt)
const MASK = [0x5a, 0xa3, 0xc7, 0x1e, 0x89, 0x4d, 0xf2, 0x36];

const ENC_A = [
  0x4f, 0x92, 0x31, 0xd8, 0x67, 0x14, 0xab, 0x5c,
  0x90, 0x2f, 0xe4, 0x73, 0x18, 0xc6, 0x55, 0xa1,
  0x3d, 0x84, 0x0b, 0x6e, 0xf1, 0x42, 0x79, 0xd0,
  0x26, 0xb8, 0x47, 0x9f, 0xc3, 0x15, 0x6a, 0xe8,
];

const ENC_B = [
  0x8c, 0x17, 0x5b, 0x64, 0x3f, 0x71, 0x20, 0x9e,
  0x41, 0xeb, 0x72, 0x0c, 0xd5, 0x28, 0x63, 0x49,
  0x9a, 0x05, 0xde, 0x37, 0x54, 0x8f, 0x1c, 0x62,
  0xbb, 0x30, 0xa9, 0x56, 0x11, 0xe7, 0x84, 0x2d,
];

const MAC_A = [
  0x71, 0xe5, 0x28, 0x9c, 0x43, 0xba, 0x16, 0x6f,
  0x0e, 0x93, 0xd4, 0x51, 0x8a, 0x27, 0xc0, 0x4b,
  0x65, 0x1f, 0xa8, 0x32, 0xde, 0x74, 0x09, 0x86,
  0xb2, 0x4c, 0x7d, 0x19, 0xe1, 0x53, 0x9a, 0x24,
];

const MAC_B = [
  0xa4, 0x3b, 0x9e, 0x07, 0x6c, 0x58, 0xd1, 0x22,
  0x47, 0xc9, 0x15, 0x83, 0x3f, 0xa6, 0x70, 0x1d,
  0x92, 0x68, 0x4b, 0xe5, 0x21, 0x0f, 0xbd, 0x74,
  0x5e, 0x82, 0x39, 0xc4, 0x17, 0x9a, 0x60, 0xf3,
];

function unmaskKey(partA, partB) {
  const out = Buffer.alloc(partA.length);
  for (let i = 0; i < partA.length; i++) {
    out[i] = (partA[i] ^ partB[i] ^ MASK[i % MASK.length]) & 0xff;
  }
  return out;
}

function collectFilesRecursive(dir, baseDir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
    if (relPath === 'assets/aistudio' || relPath.startsWith('assets/aistudio/')) {
      continue;
    }
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, baseDir));
    } else if (entry.isFile()) {
      results.push({ relPath, fullPath });
    }
  }
  return results;
}

export function packVault(distDir = DIST_DIR, outVaultPath = path.join(ROOT_DIR, 'app', 'src', 'user', 'assets', 'cosmic', 'cosmic_vault.dat')) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`Missing ${path.join(distDir, 'index.html')}. Run vite build first.`);
  }

  const files = collectFilesRecursive(distDir, distDir);
  const chunks = [];

  const countBuf = Buffer.allocUnsafe(4);
  countBuf.writeUInt32BE(files.length, 0);
  chunks.push(countBuf);

  for (const file of files) {
    const pathBuf = Buffer.from(file.relPath, 'utf8');
    const dataBuf = fs.readFileSync(file.fullPath);

    const pathLenBuf = Buffer.allocUnsafe(4);
    pathLenBuf.writeUInt32BE(pathBuf.length, 0);

    const dataLenBuf = Buffer.allocUnsafe(4);
    dataLenBuf.writeUInt32BE(dataBuf.length, 0);

    chunks.push(pathLenBuf, pathBuf, dataLenBuf, dataBuf);
  }

  const plaintext = Buffer.concat(chunks);
  const iv = crypto.randomBytes(16);
  const encKey = unmaskKey(ENC_A, ENC_B);
  const macKey = unmaskKey(MAC_A, MAC_B);

  const cipher = crypto.createCipheriv('aes-256-cbc', encKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  const signedHeaderAndBody = Buffer.concat([VAULT_MAGIC, Buffer.from([VAULT_VERSION]), iv, ciphertext]);
  const hmac = crypto.createHmac('sha256', macKey).update(signedHeaderAndBody).digest();
  const vaultBuffer = Buffer.concat([signedHeaderAndBody, hmac]);

  fs.mkdirSync(path.dirname(outVaultPath), { recursive: true });
  fs.writeFileSync(outVaultPath, vaultBuffer);

  return {
    fileCount: files.length,
    plaintextBytes: plaintext.length,
    vaultBytes: vaultBuffer.length,
    files: files.map((f) => f.relPath),
  };
}

export function verifyAndUnpackVault(vaultPath) {
  const bytes = fs.readFileSync(vaultPath);
  if (bytes.length < 4 + 1 + 16 + 16 + 32) {
    throw new Error('Vault container truncated.');
  }
  if (!bytes.subarray(0, 4).equals(VAULT_MAGIC) || bytes[4] !== VAULT_VERSION) {
    throw new Error('Invalid vault magic/version.');
  }

  const signed = bytes.subarray(0, bytes.length - 32);
  const expectedMac = bytes.subarray(bytes.length - 32);
  const macKey = unmaskKey(MAC_A, MAC_B);
  const computedMac = crypto.createHmac('sha256', macKey).update(signed).digest();

  if (!crypto.timingSafeEqual(expectedMac, computedMac)) {
    throw new Error('Vault HMAC verification failed (tampered asset container).');
  }

  const iv = bytes.subarray(5, 21);
  const ciphertext = bytes.subarray(21, bytes.length - 32);
  const encKey = unmaskKey(ENC_A, ENC_B);
  const decipher = crypto.createDecipheriv('aes-256-cbc', encKey, iv);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  let offset = 0;
  const entryCount = plaintext.readUInt32BE(offset);
  offset += 4;
  const map = new Map();
  for (let i = 0; i < entryCount; i++) {
    const pathLen = plaintext.readUInt32BE(offset);
    offset += 4;
    const relPath = plaintext.subarray(offset, offset + pathLen).toString('utf8');
    offset += pathLen;
    const dataLen = plaintext.readUInt32BE(offset);
    offset += 4;
    const data = plaintext.subarray(offset, offset + dataLen);
    offset += dataLen;
    map.set(relPath, data);
  }
  return map;
}

function cleanPlaintextAndroidWebAssets(dir) {
  for (const name of ['index.html', 'privacy-policy.html']) {
    const target = path.join(dir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
    }
  }
  const assetsSubdir = path.join(dir, 'assets');
  if (fs.existsSync(assetsSubdir)) {
    fs.rmSync(assetsSubdir, { recursive: true, force: true });
  }
}

function runViteBuild(flavor) {
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const env = { ...process.env };
  if (flavor) {
    env.VITE_APP_FLAVOR = flavor;
  } else {
    delete env.VITE_APP_FLAVOR;
  }
  execFileSync(process.execPath, [viteBin, 'build'], {
    cwd: ROOT_DIR,
    env,
    stdio: 'inherit',
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  // Remove shared main vault so user/admin flavor vaults never collide during APK mergeAssets
  cleanPlaintextAndroidWebAssets(MAIN_ASSETS_DIR);
  const staleMainVault = path.join(MAIN_ASSETS_DIR, 'cosmic_vault.dat');
  if (fs.existsSync(staleMainVault)) {
    fs.rmSync(staleMainVault, { force: true });
  }

  for (const flavor of FLAVORS) {
    const flavorAssetsDir = path.join(ROOT_DIR, 'app', 'src', flavor, 'assets', 'cosmic');
    const vaultPath = path.join(flavorAssetsDir, 'cosmic_vault.dat');
    cleanPlaintextAndroidWebAssets(flavorAssetsDir);
    console.log(`\nBuilding Vite bundle for Android flavor "${flavor}"...`);
    runViteBuild(flavor);
    const result = packVault(DIST_DIR, vaultPath);
    const verified = verifyAndUnpackVault(vaultPath);
    if (verified.size !== result.fileCount) {
      throw new Error(`Vault round-trip mismatch (${flavor}): expected ${result.fileCount}, got ${verified.size}`);
    }
    console.log(
      `Packed & verified ${result.fileCount} web assets into ${path.relative(ROOT_DIR, vaultPath)} (${result.vaultBytes} bytes).`,
    );
  }

  console.log('\nRestoring standard web preview dist build...');
  runViteBuild(null);
}
