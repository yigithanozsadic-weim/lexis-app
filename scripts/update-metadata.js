// electron-builder afterAllArtifactBuild kancası.
// Taşınabilir .exe için güncelleme metadata dosyası üretir: dist/lexis-update.json
// Uygulama bu dosyayla indirilen .exe'nin sürümünü, boyutunu ve SHA-256 özetini doğrular.
// GitHub Release'e .exe ile birlikte bu dosya da yüklenmelidir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

exports.default = async function updateMetadata(buildResult) {
  const exe = buildResult.artifactPaths.find((p) => /^LexisApp-Portable-.+\.exe$/.test(path.basename(p)));
  if (!exe) return [];
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    fs.createReadStream(exe).on('data', (c) => hash.update(c)).on('end', resolve).on('error', reject);
  });

  const meta = {
    app: pkg.productName,
    version: pkg.version,
    file: path.basename(exe),
    size: fs.statSync(exe).size,
    sha256: hash.digest('hex'),
    builtAt: new Date().toISOString()
  };
  const out = path.join(buildResult.outDir, 'lexis-update.json');
  fs.writeFileSync(out, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`  • güncelleme metadata  file=${out} version=${meta.version} size=${meta.size}`);
  return [out];
};
