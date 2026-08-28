/* 《长生劫》· 站点交互 */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ============================================================
     一、顶栏：移动端展开、滚动进度、章节高亮
     ============================================================ */
  var nav = document.getElementById('nav');
  var navToggle = document.getElementById('nav-toggle');

  navToggle.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', String(open));
  });
  nav.addEventListener('click', function (event) {
    if (event.target.tagName === 'A') {
      nav.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    }
  });

  var progressBar = document.getElementById('progress-bar');
  var toTop = document.getElementById('to-top');
  var navLinks = Array.prototype.slice.call(nav.querySelectorAll('a'));
  var sections = navLinks
    .map(function (link) { return document.querySelector(link.getAttribute('href')); })
    .filter(Boolean);

  function onScroll() {
    var scrolled = window.scrollY;
    var height = document.documentElement.scrollHeight - window.innerHeight;
    progressBar.style.width = (height > 0 ? (scrolled / height) * 100 : 0) + '%';
    toTop.hidden = scrolled < 600;

    var current = -1;
    sections.forEach(function (section, index) {
      if (section.getBoundingClientRect().top <= 140) current = index;
    });
    navLinks.forEach(function (link, index) {
      link.classList.toggle('active', index === current);
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  toTop.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  /* ============================================================
     二、区块入场动画
     ============================================================ */
  var revealTargets = document.querySelectorAll(
    '.card, .realm, .faction, .tier, .rule, .volume, .reader, .section-head'
  );
  if ('IntersectionObserver' in window && !reduceMotion) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
      // threshold 必须为 0：卷宗等区块可能远高于视口，任何非零比例都可能永不达成。
    }, { rootMargin: '0px 0px -48px 0px', threshold: 0 });

    revealTargets.forEach(function (element, index) {
      element.classList.add('reveal');
      element.style.transitionDelay = (index % 4) * 70 + 'ms';
      observer.observe(element);
    });
  }

  /* ============================================================
     三、余烬粒子背景
     ============================================================ */
  (function embers() {
    var canvas = document.getElementById('embers');
    if (!canvas || reduceMotion || !canvas.getContext) return;

    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var sparks = [];
    var width = 0;
    var height = 0;

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var count = Math.round(Math.min(70, Math.max(24, width / 22)));
      sparks = [];
      for (var i = 0; i < count; i++) sparks.push(makeSpark(true));
    }

    function makeSpark(scatter) {
      return {
        x: Math.random() * width,
        y: scatter ? Math.random() * height : height + Math.random() * 60,
        r: 0.5 + Math.random() * 1.6,
        vy: 0.12 + Math.random() * 0.45,
        drift: (Math.random() - 0.5) * 0.28,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.45,
        warm: Math.random() > 0.34
      };
    }

    function frame(time) {
      ctx.clearRect(0, 0, width, height);
      for (var i = 0; i < sparks.length; i++) {
        var s = sparks[i];
        s.y -= s.vy;
        s.x += s.drift + Math.sin(time / 1400 + s.phase) * 0.22;
        if (s.y < -12) sparks[i] = makeSpark(false);

        var fade = s.alpha * (0.45 + 0.55 * Math.sin(time / 900 + s.phase));
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = s.warm
          ? 'rgba(226, 138, 62, ' + Math.abs(fade).toFixed(3) + ')'
          : 'rgba(214, 169, 96, ' + Math.abs(fade * 0.8).toFixed(3) + ')';
        ctx.shadowBlur = 8;
        ctx.shadowColor = 'rgba(226, 121, 58, 0.55)';
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(frame);
  })();

  /* ============================================================
     四、卷宗阅读器
     ============================================================ */
  var DOCS = {
    background: { file: '故事背景.md', title: '故事背景设定' },
    outline: { file: '章节大纲.md', title: '章节大纲' },
    volume1: { file: '第一卷 废墟与火种.md', title: '第一卷 · 废墟与火种' }
  };

  /** 跳转到小节时在其上方留出的间距，目录高亮的容差与之对齐。 */
  var HEADING_OFFSET = 12;

  var tabs = Array.prototype.slice.call(document.querySelectorAll('.reader-tab'));
  var content = document.getElementById('reader-content');
  var tocList = document.getElementById('toc-list');
  var cache = {};
  var activeDoc = null;

  /** 页面位于 /web/ 下，Markdown 原文在仓库根目录；同时兼容同级放置的情况。 */
  function candidateUrls(file) {
    var name = encodeURIComponent(file);
    return ['../' + name, './' + name];
  }

  function fetchDoc(file) {
    var urls = candidateUrls(file);
    return urls.reduce(function (chain, url) {
      return chain.catch(function () {
        return fetch(url).then(function (response) {
          if (!response.ok) throw new Error(url + ' → HTTP ' + response.status);
          return response.text();
        });
      });
    }, Promise.reject(new Error('init')));
  }

  function countWords(text) {
    var stripped = text.replace(/[#>*`|\-\s]/g, '');
    return stripped.length;
  }

  function buildToc() {
    var headings = content.querySelectorAll('h1, h2, h3');
    tocList.innerHTML = '';
    if (!headings.length) {
      tocList.innerHTML = '<a class="lv1" aria-disabled="true">（本篇暂无小节）</a>';
      return [];
    }
    var anchors = [];
    Array.prototype.forEach.call(headings, function (heading, index) {
      var id = 'sec-' + index;
      heading.id = id;
      var link = document.createElement('a');
      link.href = '#' + id;
      link.textContent = heading.textContent;
      link.className = 'lv' + heading.tagName.charAt(1);
      link.addEventListener('click', function (event) {
        event.preventDefault();
        // 窄屏下阅读区不再独立滚动，改由页面整体滚动。
        if (content.scrollHeight <= content.clientHeight + 4) {
          heading.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        } else {
          content.scrollTo({
            top: heading.offsetTop - HEADING_OFFSET,
            behavior: reduceMotion ? 'auto' : 'smooth'
          });
        }
      });
      tocList.appendChild(link);
      anchors.push({ link: link, heading: heading });
    });
    return anchors;
  }

  var tocAnchors = [];
  function syncToc() {
    if (!tocAnchors.length) return;
    // 容差刚好覆盖跳转时留出的顶部间距，避免紧随其后的小节抢走高亮。
    var edge = content.scrollTop + HEADING_OFFSET + 8;
    var current = 0;
    tocAnchors.forEach(function (item, index) {
      if (item.heading.offsetTop <= edge) current = index;
    });
    tocAnchors.forEach(function (item, index) {
      item.link.classList.toggle('active', index === current);
    });
  }
  content.addEventListener('scroll', syncToc, { passive: true });

  function renderDraftNotice() {
    var notice = document.createElement('div');
    notice.className = 'draft-notice';
    notice.innerHTML =
      '<b>本卷正文尚未落笔</b>' +
      '<p>《第一卷 · 废墟与火种》目前只有卷名，正文仍在打磨中。' +
      '本卷共 60 章，讲述石烬从烬石村的废墟走向大荒决战、筑基立誓的历程。</p>' +
      '<p>可先移步<a href="#" data-jump="outline">章节大纲</a>查看逐章梗概，' +
      '或阅读<a href="#" data-jump="background">故事背景设定</a>了解世界观。</p>';
    notice.addEventListener('click', function (event) {
      var target = event.target.closest('[data-jump]');
      if (!target) return;
      event.preventDefault();
      selectDoc(target.getAttribute('data-jump'));
    });
    content.appendChild(notice);
  }

  function selectDoc(key) {
    var doc = DOCS[key];
    if (!doc || activeDoc === key) return;
    activeDoc = key;

    tabs.forEach(function (tab) {
      tab.setAttribute('aria-selected', String(tab.dataset.doc === key));
    });

    function paint(text) {
      content.innerHTML = window.MiniMarkdown.render(text);

      var meta = document.createElement('p');
      meta.className = 'reader-status';
      meta.textContent = '原文：' + doc.file + '　·　约 ' +
        countWords(text).toLocaleString('zh-CN') + ' 字';
      content.insertBefore(meta, content.firstChild);

      if (countWords(text) < 40) renderDraftNotice();

      content.scrollTop = 0;
      tocAnchors = buildToc();
      syncToc();
    }

    if (cache[key]) {
      paint(cache[key]);
      return;
    }

    content.innerHTML = '<p class="reader-status">正在展开《' + doc.title + '》……</p>';
    tocList.innerHTML = '';
    fetchDoc(doc.file)
      .then(function (text) {
        cache[key] = text;
        paint(text);
      })
      .catch(function (error) {
        content.innerHTML =
          '<div class="reader-error"><b>无法读取《' + doc.title + '》</b><br>' +
          '静态页面需要通过 HTTP 服务访问才能加载仓库中的 Markdown 原文。<br>' +
          '请在仓库根目录执行 <code>python3 -m http.server 8000</code>，' +
          '然后打开 <code>http://localhost:8000/web/</code>。<br>' +
          '<small>' + window.MiniMarkdown.escapeHtml(String(error && error.message || error)) +
          '</small></div>';
        tocList.innerHTML = '';
        tocAnchors = [];
      });
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () { selectDoc(tab.dataset.doc); });
  });

  document.querySelectorAll('[data-open-doc]').forEach(function (trigger) {
    trigger.addEventListener('click', function () {
      selectDoc(trigger.getAttribute('data-open-doc'));
    });
  });

  selectDoc('background');
})();
