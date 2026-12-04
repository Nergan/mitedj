(function () {
  try {
    var slug = decodeURIComponent(location.pathname.replace(/\/+$/, '').slice(1));
    if (localStorage.getItem('mitedj:sidebar:' + slug) === '0') {
      document.documentElement.classList.add('noside');
    }
    var width = Number(localStorage.getItem('mitedj:sidewidth'));
    if (width >= 200 && width <= 560) {
      document.documentElement.style.setProperty('--side', width + 'px');
    }
  } catch (err) {}
})();
