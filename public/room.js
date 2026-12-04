(function () {
  var VIDEO = /^[a-zA-Z0-9_-]{11}$/;
  var TRASH = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h5v2H3V5h5zm-2 6h14l-1.2 12H8.2z"/><path fill="#1c1612" d="M10 11h1.6v7H10zm4.4 0H16v7h-1.6z"/></svg>';
  var orderMessages = {
    duplicate: 'That video is already in the queue.',
    frozen: 'The queue is paused.',
    full: 'The queue is full.',
    invalid: 'Paste a YouTube video link. A playlist link counts only when it points at one video.',
    rate: 'Too many orders. Wait a moment.',
    missing: 'This room is gone.',
    down: 'The room store is down. Try again in a moment.',
    origin: 'Reload the page and try again.',
    owner: 'Enter this room from the home page with its password.',
  };

  var slug = document.body.dataset.slug || '';
  var list = document.getElementById('list');
  var stage = document.getElementById('stage');
  var orderForm = document.getElementById('order');
  var urlInput = orderForm.elements.url;
  var noteInput = orderForm.elements.note;
  var orderBtn = orderForm.querySelector('button');
  var errorEl = document.getElementById('order-error');
  var paused = document.getElementById('paused');
  var ownerBar = document.getElementById('owner');
  var freezeBtn = document.getElementById('freeze');
  var clearBtn = document.getElementById('clear-queue');
  var deleteBtn = document.getElementById('delete-room');
  var hideBtn = document.getElementById('hide');
  var showBtn = document.getElementById('show');
  var probeHost = document.getElementById('duration-probe');
  var resizer = document.getElementById('resizer');
  var items = [];
  var rendered = '';
  var currentId = '';
  var currentIndex = 0;
  var owner = false;
  var frozen = false;
  var player = null;
  var ready = false;
  var mounting = false;
  var apiFailed = false;
  var apiRequested = false;
  var playedAt = 0;
  var played = false;
  var generation = 0;
  var durations = {};
  var skipped = {};
  var probeBusy = '';
  var stopped = false;
  var draggingId = '';
  var suppressClick = false;

  function storageGet(key) {
    try { return localStorage.getItem(key) || ''; } catch (err) { return ''; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (err) {}
  }

  noteInput.value = storageGet('mitedj:note:' + slug);
  noteInput.addEventListener('input', function () {
    storageSet('mitedj:note:' + slug, noteInput.value);
  });

  function setSidebar(hidden) {
    document.documentElement.classList.toggle('noside', hidden);
    storageSet('mitedj:sidebar:' + slug, hidden ? '0' : '1');
    hideBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    showBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
  }
  hideBtn.addEventListener('click', function () { setSidebar(true); });
  showBtn.addEventListener('click', function () { setSidebar(false); });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'h' && event.key !== 'H') return;
    var tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    setSidebar(!document.documentElement.classList.contains('noside'));
  });
  setSidebar(document.documentElement.classList.contains('noside'));

  resizer.addEventListener('pointerdown', function (event) {
    event.preventDefault();
    resizer.classList.add('drag');
    document.body.classList.add('resizing');
    resizer.setPointerCapture(event.pointerId);
    function width(clientX) {
      return Math.round(Math.min(Math.max(clientX, 200), Math.min(560, window.innerWidth - 160)));
    }
    function move(ev) {
      document.documentElement.style.setProperty('--side', width(ev.clientX) + 'px');
    }
    function up(ev) {
      resizer.classList.remove('drag');
      document.body.classList.remove('resizing');
      resizer.removeEventListener('pointermove', move);
      storageSet('mitedj:sidewidth', String(width(ev.clientX)));
    }
    resizer.addEventListener('pointermove', move);
    resizer.addEventListener('pointerup', up, { once: true });
  });

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body || {}),
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    });
  }

  function markCurrent() {
    var index = items.findIndex(function (item) { return item.videoId === currentId; });
    if (index >= 0) currentIndex = index;
    var rows = list.children;
    for (var i = 0; i < rows.length; i += 1) rows[i].classList.toggle('on', rows[i].dataset.id === currentId);
  }

  function formatClock(seconds) {
    seconds = Math.round(Number(seconds));
    if (!seconds || seconds < 1 || seconds > 86400) return '';
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    var ss = (s < 10 ? '0' : '') + s;
    if (h) return h + ':' + (m < 10 ? '0' : '') + m + ':' + ss;
    return m + ':' + ss;
  }

  function rememberDuration(id, seconds) {
    var label = formatClock(seconds);
    if (!id || !label || durations[id] === label) return;
    durations[id] = label;
    var rows = list.children;
    for (var i = 0; i < rows.length; i += 1) {
      if (rows[i].dataset.id !== id) continue;
      for (var j = 0; j < items.length; j += 1) {
        if (items[j].videoId === id) fill(rows[i], items[j]);
      }
    }
  }

  function readMainDuration() {
    var id = currentId;
    var tries = 0;
    function tick() {
      if (!id || currentId !== id || durations[id]) return;
      var seconds = 0;
      try { if (player && player.getDuration) seconds = player.getDuration(); } catch (err) {}
      if (seconds > 1 && seconds < 86400) {
        rememberDuration(id, seconds);
        return;
      }
      tries += 1;
      if (tries < 8) setTimeout(tick, 500);
    }
    tick();
  }

  function scheduleProbe() {
    if (probeBusy || !probeHost || !window.YT || !YT.Player) return;
    var id = '';
    for (var i = 0; i < items.length; i += 1) {
      var videoId = items[i].videoId;
      if (videoId === currentId || durations[videoId] || skipped[videoId]) continue;
      id = videoId;
      break;
    }
    if (!id) return;
    probeBusy = id;
    probeHost.replaceChildren();
    var holder = document.createElement('div');
    probeHost.appendChild(holder);
    var settled = false;
    var timer = setTimeout(function () { finish(0); }, 5000);
    function finish(seconds) {
      if (settled || probeBusy !== id) return;
      settled = true;
      clearTimeout(timer);
      if (seconds > 1 && seconds < 86400) rememberDuration(id, seconds);
      else skipped[id] = true;
      probeBusy = '';
      probeHost.replaceChildren();
      scheduleProbe();
    }
    new YT.Player(holder, {
      host: 'https://www.youtube.com',
      videoId: id,
      width: '200',
      height: '200',
      playerVars: { autoplay: 0, controls: 0, mute: 1, playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: function (event) {
          try { event.target.mute(); } catch (err) {}
          var seconds = 0;
          try { seconds = event.target.getDuration(); } catch (err) {}
          if (seconds > 1) finish(seconds);
        },
        onStateChange: function (event) {
          var seconds = 0;
          try { seconds = event.target.getDuration(); } catch (err) {}
          if (seconds > 1) finish(seconds);
        },
        onError: function () { finish(0); },
      },
    });
  }

  function embed(id) {
    var iframe = document.createElement('iframe');
    var src = 'https://www.youtube.com/embed/' + id + '?rel=0&controls=1&fs=1';
    if (played) src += '&autoplay=1';
    iframe.src = src;
    iframe.title = 'YouTube';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    return iframe;
  }

  function dropPlayer() {
    generation += 1;
    player = null;
    ready = false;
    mounting = false;
  }

  function plain(id) {
    apiFailed = true;
    dropPlayer();
    stage.replaceChildren(embed(id));
  }

  function usePlain(id) {
    if (currentId !== id) return;
    dropPlayer();
    stage.replaceChildren(embed(id));
  }

  function onState(event, token) {
    if (token !== generation) return;
    if (event.data === 1) {
      played = true;
      playedAt = Date.now();
      readMainDuration();
    }
    if (event.data !== 0 || Date.now() - playedAt < 1500) return;
    var index = items.findIndex(function (item) { return item.videoId === currentId; });
    var next = items[index + 1];
    if (next) show(next.videoId);
  }

  function mount() {
    if (mounting || !currentId) return;
    mounting = true;
    ready = false;
    var token = generation;
    var id = currentId;
    stage.replaceChildren();
    var holder = document.createElement('div');
    stage.appendChild(holder);
    var start = function () {
      if (token !== generation || !window.YT || !YT.Player || currentId !== id || !holder.isConnected) return;
      player = new YT.Player(holder, {
        host: 'https://www.youtube.com',
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          controls: 1,
          fs: 1,
          autoplay: played ? 1 : 0,
          origin: location.origin,
        },
        events: {
          onReady: function (event) {
            if (token !== generation) return;
            ready = true;
            mounting = false;
            playedAt = Date.now();
            player = event.target;
            if (played) {
              try { event.target.playVideo(); } catch (err) {}
            }
            readMainDuration();
            scheduleProbe();
          },
          onStateChange: function (event) { onState(event, token); },
          onError: function (event) {
            if (token !== generation) return;
            var code = event && event.data;
            if (code === 2 || code === 5 || code === 100 || code === 101 || code === 150) usePlain(id);
          },
        },
      });
    };
    if (window.YT && YT.Player) {
      start();
      return;
    }
    window.onYouTubeIframeAPIReady = start;
    if (!apiRequested) {
      apiRequested = true;
      var script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = function () {
        if (token !== generation) return;
        plain(id);
      };
      document.head.appendChild(script);
    }
  }

  function show(id) {
    if (!id) {
      currentId = '';
      dropPlayer();
      var empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Nothing queued';
      stage.replaceChildren(empty);
      markCurrent();
      return;
    }
    if (id === currentId && (mounting || ready || stage.querySelector('iframe'))) {
      markCurrent();
      return;
    }
    currentId = id;
    markCurrent();
    if (probeBusy === id) {
      probeBusy = '';
      if (probeHost) probeHost.replaceChildren();
    }
    dropPlayer();
    if (apiFailed) {
      stage.replaceChildren(embed(id));
      return;
    }
    // A new player per video. loadVideoById leaves YouTube's unavailable screen up after a deletion.
    mount();
  }

  function positions() {
    var map = new Map();
    Array.prototype.forEach.call(list.children, function (row) {
      if (!row.classList.contains('leave')) map.set(row, row.getBoundingClientRect());
    });
    return map;
  }

  function playFlip(before) {
    Array.prototype.forEach.call(list.children, function (row) {
      var start = before.get(row);
      if (!start) return;
      var dy = start.top - row.getBoundingClientRect().top;
      if (!dy) return;
      row.style.transition = 'none';
      row.style.transform = 'translateY(' + dy + 'px)';
      requestAnimationFrame(function () {
        row.style.transition = 'transform .18s ease';
        row.style.transform = '';
      });
    });
  }

  function fill(row, item) {
    row.draggable = owner;
    row.classList.toggle('on', item.videoId === currentId);
    var title = row.querySelector('.title');
    title.textContent = item.title || item.videoId;
    if (item.repeat) {
      var mark = document.createElement('span');
      mark.className = 'repeat';
      mark.textContent = ' repeat';
      title.appendChild(mark);
    }
    var sub = row.querySelector('.sub');
    var bits = [];
    if (item.author) bits.push(item.author);
    if (item.note) bits.push(item.note);
    if (bits.length) {
      if (!sub) {
        sub = document.createElement('div');
        sub.className = 'sub';
        row.querySelector('.meta').appendChild(sub);
      }
      sub.textContent = bits.join(' — ');
    } else if (sub) {
      sub.remove();
    }
    var trash = row.querySelector('.trash');
    if (owner && !trash) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'trash';
      button.setAttribute('aria-label', 'Remove from queue');
      button.innerHTML = TRASH;
      button.addEventListener('click', function (event) { removeItem(item.videoId, event); });
      row.querySelector('.thumb-wrap').appendChild(button);
    } else if (!owner && trash) {
      trash.remove();
    }
    var time = row.querySelector('.time');
    var label = durations[item.videoId] || '';
    if (label) {
      if (!time) {
        time = document.createElement('span');
        time.className = 'time';
        row.querySelector('.thumb-wrap').appendChild(time);
      }
      time.textContent = label;
    } else if (time) {
      time.remove();
    }
  }

  function buildRow(item) {
    var row = document.createElement('div');
    row.className = 'item';
    row.dataset.id = item.videoId;
    row.addEventListener('click', function () {
      if (suppressClick) { suppressClick = false; return; }
      played = true;
      show(item.videoId);
    });
    row.addEventListener('dragstart', function (event) {
      if (!owner) { event.preventDefault(); return; }
      draggingId = item.videoId;
      row.classList.add('dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', item.videoId);
    });
    row.addEventListener('dragend', function () {
      draggingId = '';
      row.classList.remove('dragging', 'drop-before', 'drop-after');
      suppressClick = true;
    });
    row.addEventListener('dragover', function (event) {
      if (!owner || !draggingId || draggingId === item.videoId) return;
      event.preventDefault();
      var rect = row.getBoundingClientRect();
      var before = event.clientY < rect.top + rect.height / 2;
      row.classList.toggle('drop-before', before);
      row.classList.toggle('drop-after', !before);
    });
    row.addEventListener('dragleave', function () {
      row.classList.remove('drop-before', 'drop-after');
    });
    row.addEventListener('drop', function (event) {
      event.preventDefault();
      var before = row.classList.contains('drop-before');
      row.classList.remove('drop-before', 'drop-after');
      var ids = items.map(function (entry) { return entry.videoId; });
      var from = ids.indexOf(draggingId);
      if (from < 0) return;
      ids.splice(from, 1);
      var to = ids.indexOf(item.videoId);
      if (to < 0) return;
      if (!before) to += 1;
      moveTo(draggingId, to);
    });
    var wrap = document.createElement('div');
    wrap.className = 'thumb-wrap';
    var img = document.createElement('img');
    img.className = 'thumb';
    img.alt = '';
    img.draggable = false;
    img.src = 'https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg';
    wrap.appendChild(img);
    var meta = document.createElement('div');
    meta.className = 'meta';
    var title = document.createElement('div');
    title.className = 'title';
    meta.appendChild(title);
    row.append(wrap, meta);
    fill(row, item);
    return row;
  }

  function renderList() {
    var key = JSON.stringify(items) + (owner ? ':owner' : ':view');
    if (key === rendered) {
      markCurrent();
      return;
    }
    rendered = key;
    var before = positions();
    var scroll = list.scrollTop;
    var existing = {};
    Array.prototype.forEach.call(list.children, function (row) {
      if (row.dataset.id) existing[row.dataset.id] = row;
    });
    var seen = {};
    items.forEach(function (item) {
      seen[item.videoId] = true;
      var row = existing[item.videoId];
      if (!row) {
        row = buildRow(item);
        row.classList.add('enter');
      } else {
        row.classList.remove('leave');
        fill(row, item);
      }
      list.appendChild(row);
    });
    Object.keys(existing).forEach(function (id) {
      if (seen[id]) return;
      var row = existing[id];
      if (row.classList.contains('leave')) return;
      row.classList.add('leave');
      row.addEventListener('animationend', function (event) {
        if (event.target !== row) return;
        row.remove();
      });
    });
    list.scrollTop = scroll;
    playFlip(before);
    markCurrent();
  }

  function syncPlayback() {
    if (!items.length) {
      show('');
      return;
    }
    if (currentId && items.some(function (item) { return item.videoId === currentId; })) {
      markCurrent();
      return;
    }
    show(items[Math.min(currentIndex, items.length - 1)].videoId);
  }

  function removeItem(id, event) {
    event.stopPropagation();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/delete').then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not remove that video.';
        return;
      }
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  }

  function moveTo(id, index) {
    var from = items.findIndex(function (item) { return item.videoId === id; });
    if (from < 0 || from === index) return;
    var copy = items.slice();
    var moved = copy.splice(from, 1)[0];
    copy.splice(index, 0, moved);
    items = copy;
    rendered = '';
    renderList();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/move', { index: index }).then(function (result) {
      if (!result.ok) errorEl.textContent = orderMessages[result.data.error] || 'Could not move that video.';
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  }

  function poll() {
    return fetch('/' + encodeURIComponent(slug) + '/state.json', { cache: 'no-store', credentials: 'same-origin' }).then(function (response) {
      if (response.status === 404) {
        stopped = true;
        location.replace(location.pathname);
        return;
      }
      return response.json().catch(function () { return null; }).then(function (data) {
        if (!response.ok || !data) return;
        frozen = !!data.frozen;
        owner = !!data.owner;
        document.body.classList.toggle('owner', owner);
        document.body.classList.toggle('queue-paused', frozen);
        paused.hidden = !frozen;
        ownerBar.hidden = !owner;
        freezeBtn.checked = frozen;
        urlInput.disabled = frozen;
        noteInput.disabled = frozen;
        orderBtn.disabled = frozen;
        items = (data.items || []).filter(function (item) { return item && VIDEO.test(item.videoId || ''); });
        renderList();
        syncPlayback();
        scheduleProbe();
      });
    });
  }

  function loop() {
    if (stopped) return;
    poll().catch(function () {}).then(function () {
      if (!stopped) setTimeout(loop, 3000);
    });
  }

  orderForm.addEventListener('submit', function (event) {
    event.preventDefault();
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/order', {
      url: urlInput.value,
      note: noteInput.value,
    }).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not order that video.';
        return;
      }
      urlInput.value = '';
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  freezeBtn.addEventListener('change', function () {
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/freeze', { frozen: freezeBtn.checked }).then(function (result) {
      if (!result.ok) {
        freezeBtn.checked = frozen;
        errorEl.textContent = orderMessages[result.data.error] || 'Could not change the queue.';
        return;
      }
      return poll();
    }).catch(function () {
      freezeBtn.checked = frozen;
      errorEl.textContent = orderMessages.down;
    });
  });

  clearBtn.addEventListener('click', function () {
    if (!window.confirm('Clear the whole queue? This cannot be undone.')) return;
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/clear', {}).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not clear the queue.';
        return;
      }
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  deleteBtn.addEventListener('click', function () {
    if (!window.confirm('Delete this room and its queue? This cannot be undone.')) return;
    post('/api/rooms/' + encodeURIComponent(slug) + '/delete', {}).then(function (result) {
      if (result.ok) location.replace('/');
      else errorEl.textContent = orderMessages[result.data.error] || 'Could not delete the room.';
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  setTimeout(function () {
    if (ready || !apiRequested || stage.querySelector('iframe')) return;
    apiFailed = true;
    mounting = false;
    if (currentId) plain(currentId);
  }, 8000);

  if (slug) loop();
})();
