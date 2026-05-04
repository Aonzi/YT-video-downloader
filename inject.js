(function () {
  'use strict';

  function getPlayerResponse() {
    try {
      if (window.ytInitialPlayerResponse &&
          window.ytInitialPlayerResponse.streamingData) {
        return window.ytInitialPlayerResponse;
      }
    } catch (_) { /* ignore */ }

    try {
      var player = document.getElementById('movie_player');
      if (player && typeof player.getPlayerResponse === 'function') {
        var resp = player.getPlayerResponse();
        if (resp && resp.streamingData) return resp;
      }
    } catch (_) { /* ignore */ }

    try {
      var scripts = document.querySelectorAll('script');
      for (var i = 0; i < scripts.length; i++) {
        var text = scripts[i].textContent;
        if (!text) continue;
        var match = text.match(
          /ytInitialPlayerResponse\s*=\s*(\{.+?\});(?:\s*var\s|<\/script)/
        );
        if (match) {
          var parsed = JSON.parse(match[1]);
          if (parsed && parsed.streamingData) return parsed;
        }
      }
    } catch (_) { /* ignore */ }

    return null;
  }

  function getPlayerJsUrl() {
    try {
      var scripts = document.querySelectorAll('script[src]');
      for (var i = 0; i < scripts.length; i++) {
        var src = scripts[i].src;
        if (src && /\/s\/player\/[a-zA-Z0-9]+\/player_ias/.test(src)) {
          return src;
        }
      }
    } catch (_) { /* ignore */ }

    try {
      var html = document.documentElement.innerHTML;
      var match = html.match(/"jsUrl"\s*:\s*"([^"]*base\.js[^"]*)"/);
      if (match) {
        var url = match[1];
        if (url.startsWith('/')) url = 'https://www.youtube.com' + url;
        return url;
      }
    } catch (_) { /* ignore */ }

    return null;
  }

  function sendData() {
    var response = getPlayerResponse();
    if (!response) return false;

    var payload = {
      type: 'YT_DL_PLAYER_DATA',
      videoDetails: response.videoDetails || null,
      streamingData: response.streamingData || null,
      playerJsUrl: getPlayerJsUrl()
    };

    window.postMessage(payload, '*');
    return true;
  }

  window.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'YT_DL_REQUEST_DATA') {
      sendData();
    }
  });

  sendData();
  setTimeout(sendData, 1500);
  setTimeout(sendData, 4000);
})();
