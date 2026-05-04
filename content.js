'use strict';

/* ─── state ───────────────────────────────────────────────────── */
let videoData = null;
let lastUrl = location.href;
let buttonInjected = false;

/* ─── inject page-context script ──────────────────────────────── */
const s = document.createElement('script');
s.src = chrome.runtime.getURL('inject.js');
s.onload = () => s.remove();
(document.head || document.documentElement).appendChild(s);

/* ─── listen for player data from inject.js ───────────────────── */
window.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'YT_DL_PLAYER_DATA') return;
  videoData = {
    videoDetails: e.data.videoDetails,
    streamingData: e.data.streamingData,
    playerJsUrl: e.data.playerJsUrl,
  };
  injectDownloadButton();
});

/* ─── detect SPA navigation ──────────────────────────────────── */
const navObserver = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    videoData = null;
    buttonInjected = false;
    removeDownloadButton();
    setTimeout(requestData, 1200);
    setTimeout(requestData, 3000);
  }
});
navObserver.observe(document.body, { subtree: true, childList: true });

function requestData() {
  window.postMessage({ type: 'YT_DL_REQUEST_DATA' }, '*');
}

/* ─── message from popup ──────────────────────────────────────── */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'GET_VIDEO_DATA') {
    if (videoData) {
      sendResponse(videoData);
    } else {
      requestData();
      const timeout = setTimeout(() => sendResponse(null), 3000);
      const handler = (e) => {
        if (e.data && e.data.type === 'YT_DL_PLAYER_DATA') {
          clearTimeout(timeout);
          window.removeEventListener('message', handler);
          videoData = {
            videoDetails: e.data.videoDetails,
            streamingData: e.data.streamingData,
            playerJsUrl: e.data.playerJsUrl,
          };
          sendResponse(videoData);
        }
      };
      window.addEventListener('message', handler);
      return true; // async
    }
  }
});

/* ─── on-page download button ─────────────────────────────────── */

function removeDownloadButton() {
  const existing = document.querySelectorAll('.ytdl-download-btn');
  existing.forEach(el => el.remove());
  const dropdown = document.getElementById('ytdl-dropdown');
  if (dropdown) dropdown.remove();
}

function injectDownloadButton() {
  if (buttonInjected) return;

  const isShorts = /\/shorts\//.test(location.pathname);

  if (isShorts) {
    injectShortsButton();
  } else {
    injectVideoButton();
  }
}

function injectVideoButton() {
  // Find the actions area below the video
  const selectors = [
    'ytd-watch-metadata #actions',
    '#top-level-buttons-computed',
    'ytd-menu-renderer #top-level-buttons-computed',
    '#info #menu-container',
  ];

  let container = null;
  for (const sel of selectors) {
    container = document.querySelector(sel);
    if (container) break;
  }

  if (!container) {
    setTimeout(injectVideoButton, 1000);
    return;
  }

  const btn = createDownloadButton();
  container.appendChild(btn);
  buttonInjected = true;
}

function injectShortsButton() {
  const selectors = [
    'ytd-reel-player-overlay-renderer #actions',
    '#actions.ytd-reel-player-overlay-renderer',
  ];

  let container = null;
  for (const sel of selectors) {
    container = document.querySelector(sel);
    if (container) break;
  }

  if (!container) {
    setTimeout(injectShortsButton, 1000);
    return;
  }

  const btn = createDownloadButton(true);
  container.appendChild(btn);
  buttonInjected = true;
}

function createDownloadButton(isShorts) {
  const btn = document.createElement('button');
  btn.className = 'ytdl-download-btn' + (isShorts ? ' ytdl-shorts' : '');
  btn.title = 'Download Video';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
      <path d="M12 16l-5-5h3V4h4v7h3l-5 5z"/>
      <path d="M5 18h14v2H5z"/>
    </svg>
    ${isShorts ? '' : '<span>Download</span>'}
  `;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleDropdown(btn);
  });

  return btn;
}

function toggleDropdown(anchorBtn) {
  const existing = document.getElementById('ytdl-dropdown');
  if (existing) {
    existing.remove();
    return;
  }

  if (!videoData || !videoData.streamingData) {
    requestData();
    showToast('Loading video info...');
    return;
  }

  showDropdown(anchorBtn);
}

async function showDropdown(anchorBtn) {
  const dropdown = document.createElement('div');
  dropdown.id = 'ytdl-dropdown';
  dropdown.innerHTML = '<div class="ytdl-loading">Loading formats...</div>';

  const rect = anchorBtn.getBoundingClientRect();
  dropdown.style.position = 'fixed';
  dropdown.style.top = (rect.bottom + 4) + 'px';
  dropdown.style.left = rect.left + 'px';
  dropdown.style.zIndex = '99999';
  document.body.appendChild(dropdown);

  // Close when clicking outside
  const closeHandler = (e) => {
    if (!dropdown.contains(e.target) && e.target !== anchorBtn) {
      dropdown.remove();
      document.removeEventListener('click', closeHandler);
    }
  };
  setTimeout(() => document.addEventListener('click', closeHandler), 100);

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'PROCESS_FORMATS',
      formats: videoData.streamingData.formats || [],
      adaptiveFormats: videoData.streamingData.adaptiveFormats || [],
      playerJsUrl: videoData.playerJsUrl,
    });

    if (!response || !response.success) {
      dropdown.innerHTML = '<div class="ytdl-error">Failed to load formats</div>';
      return;
    }

    renderDropdown(dropdown, response.formats);
  } catch (err) {
    dropdown.innerHTML = `<div class="ytdl-error">Error: ${err.message}</div>`;
  }
}

function renderDropdown(dropdown, formats) {
  const title = videoData.videoDetails
    ? videoData.videoDetails.title
    : 'video';

  // Separate muxed, video-only, audio-only
  const muxed = formats.filter(f => f.hasVideo && f.hasAudio);
  const videoOnly = formats.filter(f => f.hasVideo && !f.hasAudio);
  const audioOnly = formats.filter(f => f.isAudio);

  // Sort by quality (height descending for video, bitrate descending for audio)
  muxed.sort((a, b) => b.height - a.height);
  videoOnly.sort((a, b) => b.height - a.height);
  audioOnly.sort((a, b) => b.bitrate - a.bitrate);

  // Deduplicate by quality label + container
  const dedup = (arr) => {
    const seen = new Set();
    return arr.filter(f => {
      const key = `${f.qualityLabel || f.height}-${f.container}-${f.isAudio}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  let html = '<div class="ytdl-dropdown-content">';
  html += `<div class="ytdl-title">${escapeHtml(title)}</div>`;

  if (muxed.length > 0) {
    html += '<div class="ytdl-section-label">Video + Audio</div>';
    for (const f of dedup(muxed)) {
      const size = formatSize(f.contentLength);
      html += `<button class="ytdl-format-btn" data-url="${escapeAttr(f.url)}"
        data-filename="${escapeAttr(title + '.' + f.container)}">
        <span class="ytdl-qual">${f.qualityLabel || f.quality}</span>
        <span class="ytdl-meta">${f.container.toUpperCase()} ${size}</span>
      </button>`;
    }
  }

  if (videoOnly.length > 0) {
    html += '<div class="ytdl-section-label">Video Only (no audio)</div>';
    for (const f of dedup(videoOnly).slice(0, 6)) {
      const size = formatSize(f.contentLength);
      html += `<button class="ytdl-format-btn" data-url="${escapeAttr(f.url)}"
        data-filename="${escapeAttr(title + '_video.' + f.container)}">
        <span class="ytdl-qual">${f.qualityLabel || f.quality}</span>
        <span class="ytdl-meta">${f.container.toUpperCase()} ${f.fps}fps ${size}</span>
      </button>`;
    }
  }

  if (audioOnly.length > 0) {
    html += '<div class="ytdl-section-label">Audio Only</div>';
    for (const f of dedup(audioOnly).slice(0, 4)) {
      const size = formatSize(f.contentLength);
      const kbps = Math.round(f.bitrate / 1000);
      html += `<button class="ytdl-format-btn" data-url="${escapeAttr(f.url)}"
        data-filename="${escapeAttr(title + '_audio.' + f.container)}">
        <span class="ytdl-qual">${kbps} kbps</span>
        <span class="ytdl-meta">${f.container.toUpperCase()} ${size}</span>
      </button>`;
    }
  }

  if (muxed.length === 0 && videoOnly.length === 0 && audioOnly.length === 0) {
    html += '<div class="ytdl-error">No downloadable formats found</div>';
  }

  html += '</div>';
  dropdown.innerHTML = html;

  // Attach click handlers
  dropdown.querySelectorAll('.ytdl-format-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.url;
      const filename = btn.dataset.filename;
      downloadFile(url, filename);
      dropdown.remove();
    });
  });
}

function downloadFile(url, filename) {
  chrome.runtime.sendMessage({
    type: 'DOWNLOAD',
    url: url,
    filename: filename,
  }, (resp) => {
    if (resp && resp.success) {
      showToast('Download started!');
    } else {
      showToast('Download failed: ' + (resp ? resp.error : 'unknown error'));
    }
  });
}

/* ─── toast notifications ─────────────────────────────────────── */
function showToast(message) {
  const existing = document.getElementById('ytdl-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'ytdl-toast';
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => toast.classList.add('ytdl-toast-show'), 10);
  setTimeout(() => {
    toast.classList.remove('ytdl-toast-show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/* ─── helpers ─────────────────────────────────────────────────── */
function formatSize(bytes) {
  const n = parseInt(bytes, 10);
  if (!n || isNaN(n)) return '';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
