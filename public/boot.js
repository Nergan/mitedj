(function () {
  try {
    var slug = decodeURIComponent(location.pathname.replace(/\/+$/, '').slice(1));
    if (localStorage.getItem('mitedj:sidebar:' + slug) === '0') {
      document.documentElement.classList.add('noside');
    }
  } catch (err) {}
})();
