(function () {
  var VIDEO = /^[a-zA-Z0-9_-]{11}$/;
  var TRASH = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M6 1h4l1 2h4v2H1V3h4zm-2 4h12l-1 10H5z"/></svg>';
  var orderMessages = {
    duplicate: 'That video is already in the queue.',
    frozen: 'Orders are paused.',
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
  var deleteBtn = document.getElementById('delete-room');
  var toggle = document.getElementById('toggle');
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
  var stopped = false;

  document.getElementById('room-name').textContent = slug;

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

  function applyToggle() {
    var hidden = document.documentElement.classList.contains('noside');
    toggle.textContent = hidden ? 'Show' : 'Hide';
    toggle.setAttribute('aria-pressed', hidden ? 'true' : 'false');
  }
  toggle.addEventListener('click', function () {
    document.documentElement.classList.toggle('noside');
    storageSet('mitedj:sidebar:' + slug, document.documentElement.classList.contains('noside') ? '0' : '1');
    applyToggle();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'h' && event.key !== 'H') return;
    var tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    toggle.click();
  });
  applyToggle();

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

  function plain(id) {
    apiFailed = true;
    mounting = false;
    ready = false;
    player = null;
    var iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube.com/embed/' + id + '?rel=0';
    iframe.title = 'YouTube';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.replaceChildren(iframe);
  }

  function onReady() {
    ready = true;
    mounting = false;
    playedAt = Date.now();
    var playing = '';
    try { playing = player.getVideoData().video_id || ''; } catch (err) {}
    if (currentId && playing && playing !== currentId && typeof player.loadVideoById === 'function') player.loadVideoById(currentId);
  }

  function onState(event) {
    if (event.data === 1) playedAt = Date.now();
    if (event.data !== 0 || Date.now() - playedAt < 1500) return;
    var index = items.findIndex(function (item) { return item.videoId === currentId; });
    var next = items[index + 1];
    if (next) show(next.videoId);
  }

  function mount() {
    if (mounting) return;
    mounting = true;
    ready = false;
    stage.replaceChildren();
    var holder = document.createElement('div');
    holder.id = 'yt';
    stage.appendChild(holder);
    var start = function () {
      if (!window.YT || !YT.Player || !currentId) return;
      player = new YT.Player('yt', {
        host: 'https://www.youtube.com',
        videoId: currentId,
        width: '100%',
        height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, origin: location.origin },
        events: { onReady: onReady, onStateChange: onState },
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
        mounting = false;
        apiFailed = true;
        if (currentId) plain(currentId);
      };
      document.head.appendChild(script);
    }
  }

  function show(id) {
    if (!id) {
      currentId = '';
      mounting = false;
      ready = false;
      player = null;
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
    if (apiFailed) {
      plain(id);
      return;
    }
    if (player && ready && typeof player.loadVideoById === 'function') {
      player.loadVideoById(id);
      return;
    }
    mount();
  }

  function renderList() {
    var key = JSON.stringify(items) + (owner ? ':owner' : ':view');
    if (key === rendered) {
      markCurrent();
      return;
    }
    rendered = key;
    var scroll = list.scrollTop;
    list.replaceChildren();
    items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'item';
      row.dataset.id = item.videoId;
      row.addEventListener('click', function () { show(item.videoId); });
      var wrap = document.createElement('div');
      wrap.className = 'thumb-wrap';
      var img = document.createElement('img');
      img.className = 'thumb';
      img.alt = '';
      img.draggable = false;
      img.src = 'https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg';
      wrap.appendChild(img);
      if (owner) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'trash';
        button.setAttribute('aria-label', 'Remove from queue');
        button.innerHTML = TRASH;
        button.addEventListener('click', function (event) { removeItem(item.videoId, event); });
        wrap.appendChild(button);
      }
      var meta = document.createElement('div');
      meta.className = 'meta';
      var title = document.createElement('div');
      title.className = 'title';
      title.textContent = item.title || item.videoId;
      if (item.repeat) {
        var mark = document.createElement('span');
        mark.className = 'repeat';
        mark.textContent = ' repeat';
        title.appendChild(mark);
      }
      meta.appendChild(title);
      var bits = [];
      if (item.author) bits.push(item.author);
      if (item.note) bits.push(item.note);
      if (bits.length) {
        var sub = document.createElement('div');
        sub.className = 'sub';
        sub.textContent = bits.join(' — ');
        meta.appendChild(sub);
      }
      row.append(wrap, meta);
      if (item.videoId === currentId) row.classList.add('on');
      list.appendChild(row);
    });
    list.scrollTop = scroll;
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

  function poll() {
    return fetch('/' + encodeURIComponent(slug) + '/state.json', { cache: 'no-store', credentials: 'same-origin' }).then(function (response) {
      if (response.status === 404) {
        stopped = true;
        items = [];
        rendered = '';
        list.replaceChildren();
        ownerBar.hidden = true;
        show('');
        var gone = stage.querySelector('.empty');
        if (gone) gone.textContent = 'This room is gone.';
        return;
      }
      return response.json().catch(function () { return null; }).then(function (data) {
        if (!response.ok || !data) return;
        frozen = !!data.frozen;
        owner = !!data.owner;
        document.body.classList.toggle('owner', owner);
        paused.hidden = !frozen;
        ownerBar.hidden = !owner;
        freezeBtn.textContent = frozen ? 'Resume orders' : 'Pause orders';
        urlInput.disabled = frozen;
        noteInput.disabled = frozen;
        orderBtn.disabled = frozen;
        items = (data.items || []).filter(function (item) { return item && VIDEO.test(item.videoId || ''); });
        renderList();
        syncPlayback();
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

  freezeBtn.addEventListener('click', function () {
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/freeze', { frozen: !frozen }).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not change orders.';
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
