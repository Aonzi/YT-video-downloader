'use strict';

/* ─── player.js cache ──────────────────────────────────────────── */
const playerCache = {};

async function fetchPlayerJs(url) {
  if (playerCache[url]) return playerCache[url];
  const res = await fetch(url);
  const text = await res.text();
  playerCache[url] = text;
  return text;
}

/* ─── signature decipher ───────────────────────────────────────── */

function extractDecipherFunction(playerJs) {
  // Find the top-level decipher wrapper, e.g.  var Xo={...}; function Yo(a){...}
  const fnPatterns = [
    /\b[cs]\s*&&\s*[adf]\.set\([^,]+\s*,\s*encodeURIComponent\(([a-zA-Z0-9$]+)\(/,
    /\bm=([a-zA-Z0-9$]{2,})\(decodeURIComponent\(h\.s\)\)/,
    /\bc\s*&&\s*d\.set\([^,]+\s*,\s*(?:encodeURIComponent\s*\()([a-zA-Z0-9$]+)\(/,
    /\bc\s*&&\s*[a-z]\.set\([^,]+\s*,\s*([a-zA-Z0-9$]+)\(/,
    /\bc\s*&&\s*[a-z]\.set\([^,]+\s*,\s*encodeURIComponent\(([a-zA-Z0-9$]+)\(/,
  ];

  let funcName = null;
  for (const pat of fnPatterns) {
    const m = playerJs.match(pat);
    if (m) { funcName = m[1]; break; }
  }
  if (!funcName) return null;

  const esc = funcName.replace(/[$]/g, '\\$');

  // Extract the function body
  const funcPattern = new RegExp(
    `${esc}\\s*=\\s*function\\s*\\(([^)]+)\\)\\s*\\{([^}]+)\\}`, 's'
  );
  let match = playerJs.match(funcPattern);
  if (!match) {
    const altPattern = new RegExp(
      `function\\s+${esc}\\s*\\(([^)]+)\\)\\s*\\{([^}]+)\\}`, 's'
    );
    match = playerJs.match(altPattern);
  }
  if (!match) return null;

  const argName = match[1].trim();
  const body = match[2];

  // Find the helper object name (e.g. Xo in Xo.abc(a, 5))
  const helperMatch = body.match(/([a-zA-Z0-9$]+)\.[a-zA-Z0-9$]+\(/);
  if (!helperMatch) return null;
  const helperName = helperMatch[1];
  const helperEsc = helperName.replace(/[$]/g, '\\$');

  // Extract the helper object definition
  const helperPattern = new RegExp(
    `var\\s+${helperEsc}\\s*=\\s*\\{([\\s\\S]*?)\\};`
  );
  const helperMatch2 = playerJs.match(helperPattern);
  if (!helperMatch2) return null;

  const helperCode = `var ${helperName} = {${helperMatch2[1]}};`;

  // Build the decipher function
  const code = `${helperCode}
function decipher(${argName}) {
  ${body}
}`;

  return code;
}

function extractNTransformFunction(playerJs) {
  // Find the n-parameter transform function
  const patterns = [
    /&&\(b=a\.get\("n"\)\)&&\(b=([a-zA-Z0-9$]+)(?:\[(\d+)\])?\(b\)/,
    /&&\(b=a\.get\("n"\)\)&&\(b=([a-zA-Z0-9$]+)\(b\)/,
    /;\s*([a-zA-Z0-9$]+)\s*=\s*function\([a-zA-Z]\)\s*\{[^}]*?\.join\(""\)/,
  ];

  let funcName = null;
  let arrayIndex = null;
  for (const pat of patterns) {
    const m = playerJs.match(pat);
    if (m) {
      funcName = m[1];
      if (m[2] !== undefined) arrayIndex = parseInt(m[2]);
      break;
    }
  }
  if (!funcName) return null;

  const esc = funcName.replace(/[$]/g, '\\$');

  // If there's an array index, resolve the actual function name
  if (arrayIndex !== null) {
    const arrPattern = new RegExp(
      `var\\s+${esc}\\s*=\\s*\\[([^\\]]+)\\]`
    );
    const arrMatch = playerJs.match(arrPattern);
    if (arrMatch) {
      const elements = arrMatch[1].split(',').map(s => s.trim());
      if (elements[arrayIndex]) {
        funcName = elements[arrayIndex];
      }
    }
  }

  const esc2 = funcName.replace(/[$]/g, '\\$');

  // Extract function body - look for the enhanced format
  const funcPatterns = [
    new RegExp(`${esc2}\\s*=\\s*function\\s*\\(([^)]+)\\)\\s*\\{([\\s\\S]*?)\\}\\s*;`, 's'),
    new RegExp(`function\\s+${esc2}\\s*\\(([^)]+)\\)\\s*\\{([\\s\\S]*?)\\}\\s*;`, 's'),
  ];

  for (const pat of funcPatterns) {
    const m = playerJs.match(pat);
    if (m) {
      return `function nTransform(${m[1]}) { ${m[2]} }`;
    }
  }

  return null;
}

function runDecipher(code, sig) {
  try {
    const fn = new Function(code + '\nreturn decipher(arguments[0]);');
    return fn(sig);
  } catch (e) {
    console.error('Decipher failed:', e);
    return null;
  }
}

function runNTransform(code, n) {
  try {
    const fn = new Function(code + '\nreturn nTransform(arguments[0]);');
    return fn(n);
  } catch (e) {
    console.error('N-transform failed:', e);
    return n;
  }
}

/* ─── URL processing ──────────────────────────────────────────── */

async function processFormats(formats, playerJsUrl) {
  if (!formats || formats.length === 0) return [];

  let decipherCode = null;
  let nTransformCode = null;
  let playerJs = null;

  // Check if any format needs deciphering
  const needsDecipher = formats.some(f => f.signatureCipher || f.cipher);
  if ((needsDecipher || true) && playerJsUrl) {
    try {
      playerJs = await fetchPlayerJs(playerJsUrl);
      decipherCode = extractDecipherFunction(playerJs);
      nTransformCode = extractNTransformFunction(playerJs);
    } catch (e) {
      console.warn('Failed to fetch/parse player.js:', e);
    }
  }

  const processed = [];

  for (const fmt of formats) {
    let url = fmt.url || null;

    // Handle signatureCipher
    if (!url && (fmt.signatureCipher || fmt.cipher)) {
      const cipher = fmt.signatureCipher || fmt.cipher;
      const params = new URLSearchParams(cipher);
      url = params.get('url');
      const sig = params.get('s');
      const sp = params.get('sp') || 'signature';

      if (url && sig && decipherCode) {
        const deciphered = runDecipher(decipherCode, decodeURIComponent(sig));
        if (deciphered) {
          url += `&${sp}=${encodeURIComponent(deciphered)}`;
        }
      }
    }

    if (!url) continue;

    // Apply n-parameter transform to avoid throttling
    if (nTransformCode) {
      try {
        const urlObj = new URL(url);
        const n = urlObj.searchParams.get('n');
        if (n) {
          const transformed = runNTransform(nTransformCode, n);
          if (transformed && transformed !== n) {
            urlObj.searchParams.set('n', transformed);
            url = urlObj.toString();
          }
        }
      } catch (_) { /* ignore */ }
    }

    const mimeType = fmt.mimeType || '';
    const isAudio = mimeType.startsWith('audio/');
    const isVideo = mimeType.startsWith('video/');

    const codecMatch = mimeType.match(/codecs="([^"]+)"/);
    const codec = codecMatch ? codecMatch[1] : '';

    let container = 'mp4';
    if (mimeType.includes('webm')) container = 'webm';
    else if (mimeType.includes('mp4')) container = 'mp4';
    else if (mimeType.includes('3gpp')) container = '3gp';

    processed.push({
      itag: fmt.itag,
      url: url,
      mimeType: mimeType,
      codec: codec,
      container: container,
      quality: fmt.qualityLabel || fmt.quality || '',
      qualityLabel: fmt.qualityLabel || '',
      bitrate: fmt.bitrate || 0,
      averageBitrate: fmt.averageBitrate || 0,
      width: fmt.width || 0,
      height: fmt.height || 0,
      contentLength: fmt.contentLength || '0',
      fps: fmt.fps || 0,
      isAudio: isAudio,
      isVideo: isVideo,
      hasAudio: !isVideo || (fmt.audioQuality !== undefined),
      hasVideo: !isAudio,
      audioQuality: fmt.audioQuality || '',
      audioSampleRate: fmt.audioSampleRate || '',
      audioChannels: fmt.audioChannels || 0,
    });
  }

  return processed;
}

/* ─── message handling ────────────────────────────────────────── */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'PROCESS_FORMATS') {
    const allFormats = [
      ...(msg.formats || []),
      ...(msg.adaptiveFormats || []),
    ];
    processFormats(allFormats, msg.playerJsUrl)
      .then(processed => sendResponse({ success: true, formats: processed }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async
  }

  if (msg.type === 'DOWNLOAD') {
    const filename = sanitizeFilename(msg.filename || 'video');
    chrome.downloads.download(
      { url: msg.url, filename: filename },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ success: true, downloadId: downloadId });
        }
      }
    );
    return true;
  }
});

function sanitizeFilename(name) {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 200);
}
