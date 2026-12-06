// Yerel dosya tabanlı veri saklama (%APPDATA%\Lexis App\...)
const fs = require('fs');
const path = require('path');

function createStore(baseDir) {
  fs.mkdirSync(baseDir, { recursive: true });

  function filePath(name) {
    return path.join(baseDir, name);
  }

  function read(name, fallback) {
    try {
      // Dosya başka bir editörle kaydedildiyse baştaki BOM işaretini at.
      const raw = fs.readFileSync(filePath(name), 'utf8').replace(/^﻿/, '');
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  // Önce geçici dosyaya yaz, sonra yeniden adlandır: yarım kalmış yazımlar veriyi bozmaz.
  function write(name, data) {
    const target = filePath(name);
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  return { read, write, filePath, baseDir };
}

module.exports = { createStore };
