'use strict';

const statusEl = document.getElementById('status');
const videoInfoEl = document.getElementById('video-info');
const formatsEl = document.getElementById('formats-container');
const loadingEl = document.getElementById('loading');
const errorEl = document.getElementById('error');

const thumbnailEl = document.getElementById('thumbnail');
const titleEl = document.getElementById('video-title');
const durationEl = document.getElementById('video-duration');

const listMuxed = document.getElementById('list-muxed');
const listVideo = document.getElementById('list-video');
const listAudio = document.getElementById('list-audio');
const sectionMuxed = document.getElementById('section-muxed');
const sectionVideo = document.getElementById('section-video');
const sectionAudio = document.getElementById('section-audio');

init();

async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.includes('youtube.com')) {
      showStatus('Navigate to a YouTube video to download');
      return;
    }

    // Check if it's a video or shorts page
    const url = new URL(tab.url);
    const isVideo = url.pathname === '/watch' || /^\/shorts\//.test(url.pathname);
    if (!isVideo) {
      showStatus('Navigate to a YouTube video to download');
      return;
    }

    showLoading();

    // Request video data from content script
    let data = null;
    try {
      data = await chrome.tabs.sendMessage(tab.id, { type: 'GET_VIDEO_DATA' });
    } catch (e) {
      showError('Could not connect to YouTube page. Try refreshing the page.');
      return;
    }

    if (!data || !data.streamingData) {
      showError('Could not extract video data. Try refreshing the YouTube page.');
      return;
    }

    // Show video info
    if (data.videoDetails) {
      const vd = data.videoDetails;
      titleEl.textContent = vd.title || 'Untitled';
      durationEl.textContent = formatDuration(parseInt(vd.lengthSeconds || '0', 10));

      if (vd.thumbnail && vd.thumbnail.thumbnails) {
        const best = vd.thumbnail.thumbnails[vd.thumbnail.thumbnails.length - 1];
        if (best) thumbnailEl.src = best.url;
      }
      videoInfoEl.classList.remove('hidden');
    }

    // Process formats via background
    const response = await chrome.runtime.sendMessage({
      type: 'PROCESS_FORMATS',
      formats: data.streamingData.formats || [],
      adaptiveFormats: data.streamingData.adaptiveFormats || [],
      playerJsUrl: data.playerJsUrl,
    });

    if (!response || !response.success) {
      showError('Failed to process video formats.');
      return;
    }

    displayFormats(response.formats, data.videoDetails ? data.videoDetails.title : 'video');

  } catch (err) {
    showError('Error: ' + err.message);
  }
}

function displayFormats(formats, videoTitle) {
  const muxed = formats.filter(f => f.hasVideo && f.hasAudio);
  const videoOnly = formats.filter(f => f.hasVideo && !f.hasAudio);
  const audioOnly = formats.filter(f => f.isAudio);

  muxed.sort((a, b) => b.height - a.height);
  videoOnly.sort((a, b) => b.height - a.height);
  audioOnly.sort((a, b) => b.bitrate - a.bitrate);

  const dedup = (arr) => {
    const seen = new Set();
    return arr.filter(f => {
      const key = `${f.qualityLabel || f.height}-${f.container}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const dedupedMuxed = dedup(muxed);
  const dedupedVideo = dedup(videoOnly).slice(0, 6);
  const dedupedAudio = dedup(audioOnly).slice(0, 4);

  if (dedupedMuxed.length > 0) {
    for (const f of dedupedMuxed) {
      listMuxed.appendChild(createFormatItem(f, videoTitle, ''));
    }
    sectionMuxed.classList.remove('hidden');
  }

  if (dedupedVideo.length > 0) {
    for (const f of dedupedVideo) {
      listVideo.appendChild(createFormatItem(f, videoTitle, '_video'));
    }
    sectionVideo.classList.remove('hidden');
  }

  if (dedupedAudio.length > 0) {
    for (const f of dedupedAudio) {
      listAudio.appendChild(createFormatItem(f, videoTitle, '_audio'));
    }
    sectionAudio.classList.remove('hidden');
  }

  if (dedupedMuxed.length === 0 && dedupedVideo.length === 0 && dedupedAudio.length === 0) {
    showError('No downloadable formats found for this video.');
    return;
  }

  hideLoading();
  statusEl.classList.add('hidden');
  formatsEl.classList.remove('hidden');
}

function createFormatItem(format, videoTitle, suffix) {
  const item = document.createElement('div');
  item.className = 'format-item';

  const size = formatSize(format.contentLength);
  const isAudio = format.isAudio;

  let qualityText = '';
  let metaText = '';

  if (isAudio) {
    const kbps = Math.round(format.bitrate / 1000);
    qualityText = `${kbps} kbps`;
    metaText = `${format.container.toUpperCase()} ${size}`;
  } else {
    qualityText = format.qualityLabel || `${format.height}p`;
    const parts = [format.container.toUpperCase()];
    if (format.fps > 30) parts.push(format.fps + 'fps');
    if (size) parts.push(size);
    metaText = parts.join(' · ');
  }

  item.innerHTML = `
    <div class="format-info">
      <span class="format-quality">${escapeHtml(qualityText)}</span>
      <span class="format-meta">${escapeHtml(metaText)}</span>
    </div>
    <div class="format-download-icon">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
        <path d="M12 16l-5-5h3V4h4v7h3l-5 5z"/>
        <path d="M5 18h14v2H5z"/>
      </svg>
    </div>
  `;

  item.addEventListener('click', () => {
    const filename = sanitizeFilename(videoTitle + suffix + '.' + format.container);
    chrome.runtime.sendMessage({
      type: 'DOWNLOAD',
      url: format.url,
      filename: filename,
    }, (resp) => {
      if (resp && resp.success) {
        item.style.background = '#1a3a1a';
        setTimeout(() => item.style.background = '', 1500);
      } else {
        item.style.background = '#3a1a1a';
        setTimeout(() => item.style.background = '', 1500);
      }
    });
  });

  return item;
}

/* ─── helpers ─────────────────────────────────────────────────── */

function showStatus(msg) {
  statusEl.querySelector('.status-message').textContent = msg;
  statusEl.classList.remove('hidden');
  hideLoading();
}

function showLoading() {
  statusEl.classList.add('hidden');
  errorEl.classList.add('hidden');
  loadingEl.classList.remove('hidden');
}

function hideLoading() {
  loadingEl.classList.add('hidden');
}

function showError(msg) {
  hideLoading();
  statusEl.classList.add('hidden');
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
}

function formatDuration(seconds) {
  if (!seconds || isNaN(seconds)) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSize(bytes) {
  const n = parseInt(bytes, 10);
  if (!n || isNaN(n)) return '';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function sanitizeFilename(name) {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 200);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
