function clean(value, max) {
  return String(value || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
}

async function videoMeta(id) {
  const endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(4000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0',
      },
    });
    if (!response.ok) return { title: id, author: '' };
    const data = await response.json();
    return {
      title: clean(data.title, 140) || id,
      author: clean(data.author_name, 80),
    };
  } catch {
    return { title: id, author: '' };
  }
}

module.exports = { videoMeta };
