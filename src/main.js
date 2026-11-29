// Zen Visuals: motion and small enhancements, no libraries.
(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // Per-frame work never asks the browser for layout: positions are measured once and reused until something
  // on the page changes size, and a style is only written when its value has actually changed.
  const geo = new Map();
  const box = (el) => {
    let g = geo.get(el);
    if (!g) { const r = el.getBoundingClientRect(); g = { top: r.top + window.scrollY, h: r.height }; geo.set(el, g); }
    const top = g.top - window.scrollY;
    return { top, bottom: top + g.h, height: g.h };
  };
  const invalidate = () => geo.clear();
  window.addEventListener('resize', invalidate);
  window.addEventListener('load', invalidate);
  if ('ResizeObserver' in window) new ResizeObserver(invalidate).observe(document.body);
  const lite = root.classList.contains('lite');
  const setVar = (el, k, v) => { const m = el.__z || (el.__z = {}); if (m[k] !== v) { m[k] = v; el.style.setProperty(k, v); } };
  const setTf = (el, v) => { if (el.__tf !== v) { el.__tf = v; el.style.transform = v; } };
  let holding = false;            // lite: videos wait while the page is moving
  let rerun = () => {};
  let footerReel = () => {};      // set up further down, called from the scroll loop           // re-applies the scroll-linked state once the page settles
  const wanted = new Set();       // clips asked to play while held
  const playSafe = (v) => { if (holding && v.id !== 'player-video') { wanted.add(v); return; } const p = v.play(); if (p && p.catch) p.catch(() => {}); };

  // ---------- header reel: play on screen, pause off screen ----------
  const heroVideo = document.querySelector('.hero-video');
  if (heroVideo) {
    if (reduceMotion) heroVideo.pause();
    else if ('IntersectionObserver' in window) {
      new IntersectionObserver(([en]) => { if (en.isIntersecting) playSafe(heroVideo); else heroVideo.pause(); }).observe(heroVideo);
    }
  }

  // ---------- smooth scrolling for mouse wheels (not touch, not reduced motion) ----------
  const smooth = (() => {
    if (reduceMotion || !finePointer) return null;
    let target = window.scrollY;
    let current = window.scrollY;
    let running = false;
    const max = () => root.scrollHeight - window.innerHeight;
    const blocked = (e) => e.ctrlKey || root.classList.contains('menu-open') || document.querySelector('dialog[open]')
      || (e.target instanceof Element && e.target.closest('textarea, select, [data-native-scroll]'));
    const tick = () => {
      current += (target - current) * 0.13;
      if (Math.abs(target - current) < 0.4) { current = target; running = false; }
      window.scrollTo(0, current);
      if (running) requestAnimationFrame(tick);
    };
    const go = (y) => {
      target = clamp(y, 0, max());
      if (!running) { running = true; current = window.scrollY; requestAnimationFrame(tick); }
    };
    window.addEventListener('wheel', (e) => {
      if (blocked(e) || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1;
      go((running ? target : window.scrollY) + e.deltaY * unit);
    }, { passive: false });
    // Keyboard, scrollbar and find-in-page move the page directly: follow them.
    window.addEventListener('scroll', () => { if (!running) target = current = window.scrollY; }, { passive: true });
    return { go };
  })();

  // In-page links glide to their section.
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href').slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el && id !== 'top') return;
      e.preventDefault();
      const y = el ? el.getBoundingClientRect().top + window.scrollY - (id === 'top' ? 0 : 64) : 0;
      if (smooth) smooth.go(y); else window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
      if (el && id !== 'top') { history.replaceState(null, '', '#' + id); }
    });
  });

  // ---------- mobile menu ----------
  const toggle = document.querySelector('.menu-toggle');
  const menu = document.getElementById('mobile-menu');
  if (toggle && menu) {
    const word = toggle.querySelector('.menu-word');
    const setMenu = (open) => {
      root.classList.toggle('menu-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      if (word) word.textContent = open ? 'Close' : 'Menu';
      if (open) menu.removeAttribute('inert'); else menu.setAttribute('inert', '');
    };
    toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
    menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
    window.matchMedia('(min-width: 761px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });
  }

  // ---------- top bar: plain over the first screen, solid after it, tucks away while reading ----------
  const bar = document.getElementById('topbar');
  const heroEl = document.querySelector('[data-hero]');
  if (bar) {
    if (heroEl && 'IntersectionObserver' in window) {
      new IntersectionObserver(([en]) => bar.classList.toggle('is-solid', !en.isIntersecting), { rootMargin: '-76px 0px 0px 0px' }).observe(heroEl);
    } else bar.classList.add('is-solid');
    let lastY = window.scrollY;
    window.addEventListener('scroll', () => {
      const y = window.scrollY;
      if (!root.classList.contains('menu-open')) {
        if (y > 400 && y - lastY > 4) bar.classList.add('is-hidden');
        else if (lastY - y > 4 || y < 400) bar.classList.remove('is-hidden');
      }
      lastY = y;
    }, { passive: true });
  }

  // ---------- entrances ----------
  const splitWords = (el) => {
    let n = 0;
    const walk = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            const w = document.createElement('span'); w.className = 'w';
            const inner = document.createElement('span'); inner.textContent = part; inner.style.setProperty('--i', n++);
            w.appendChild(inner); frag.appendChild(w);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && !child.hasAttribute('data-type') && !child.classList.contains('sr')) walk(child);
      });
    };
    walk(el); // the words stay real text with their spaces, so screen readers read the line as normal
    el.classList.add('split');
  };

  // Typing: the italic words of a heading write themselves out, letter by letter.
  // The full text keeps its space while it types, so nothing around it moves.
  const typeOut = (el, delay = 0) => {
    const full = el.textContent;
    if (!full.trim() || el.dataset.typed) return;
    el.dataset.typed = '1';
    // screen readers get the words whole from a hidden copy (a label on a plain span isn't allowed)
    el.innerHTML = '<span class="sr"></span><span class="typed" aria-hidden="true"></span><span class="type-caret" aria-hidden="true"></span><span class="type-rest" aria-hidden="true"></span>';
    el.firstChild.textContent = full;
    const typed = el.firstChild.nextSibling;
    const caret = typed.nextSibling;
    const rest = caret.nextSibling;
    rest.textContent = full;
    let i = 0;
    const step = () => {
      i += 1;
      typed.textContent = full.slice(0, i);
      rest.textContent = full.slice(i);
      if (i < full.length) setTimeout(step, full[i - 1] === ' ' ? 90 : 42 + Math.random() * 46);
      else setTimeout(() => caret.classList.add('is-done'), 1400);
    };
    setTimeout(step, delay);
  };
  window.zenType = typeOut;
  if (reduceMotion) window.zenType = () => {};

  if (!reduceMotion && 'IntersectionObserver' in window) {
    document.querySelectorAll('[data-type-now]').forEach((el) => typeOut(el, Number(el.dataset.typeDelay) || 900));
    const tio = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      tio.unobserve(en.target);
      en.target.querySelectorAll('[data-type]').forEach((em) => {
        const words = en.target.querySelectorAll('.w').length;
        typeOut(em, 350 + words * 70);
      });
    }), { rootMargin: '0px 0px -15% 0px' });
    document.querySelectorAll('h1, h2, h3').forEach((h) => { if (h.querySelector('[data-type]')) tio.observe(h); });

    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    }), { rootMargin: '0px 0px -10% 0px', threshold: 0.05 });

    document.querySelectorAll('.h-display:not(h1), [data-split]').forEach((el) => { splitWords(el); io.observe(el); });
    // Stagger the parts of each section in reading order.
    document.querySelectorAll('main > section, .films > div').forEach((sec) => {
      let i = 0;
      sec.querySelectorAll(':scope [data-reveal]').forEach((el) => {
        if (!el.style.getPropertyValue('--d')) el.style.setProperty('--d', `${Math.min(i++, 5) * 80}ms`);
      });
    });
    document.querySelectorAll('[data-reveal], .shot, [data-shutter]').forEach((el) => io.observe(el));
  } else {
    document.querySelectorAll('[data-reveal], .shot').forEach((el) => el.classList.add('is-in'));
  }

  // ---------- scroll-linked moves, one loop ----------
  const heroMark = document.querySelector('[data-hero-mark]');
  const heroFilm = document.querySelector('.hero-film');
  const footerMark = document.querySelector('[data-footer-mark]');
  const drifters = [...document.querySelectorAll('.shot-frame, .about-pic')];
  // Chapters: one wedding film per screen; scrolling moves from one to the next.
  const phone = window.matchMedia('(max-width: 760px)').matches;
  const chapterSets = reduceMotion ? [] : [...document.querySelectorAll('[data-chapters]')].map((wrap) => {
    const items = [...wrap.querySelectorAll('.chapter')];
    const nums = [...wrap.querySelectorAll('[data-ch-num]')];
    const fills = [...wrap.querySelectorAll('[data-ch-fill]')];
    const title = wrap.querySelector('[data-ch-title]');
    const meta = wrap.querySelector('[data-ch-meta]');
    let active = 0, loaded = false;
    const load = () => {
      if (loaded) return; loaded = true;
      items.forEach((it) => {
        const v = it.querySelector('.chapter-loop');
        if (!v) return;
        v.src = phone ? v.dataset.srcMobile : v.dataset.src;
        v.addEventListener('playing', () => v.classList.add('is-playing'));
      });
    };
    const play = (i) => items.forEach((it, j) => {
      const v = it.querySelector('.chapter-loop');
      if (!v) return;
      if (j === i) playSafe(v); else v.pause();
    });
    const swap = (el, text) => {
      if (!el || el.textContent === text) return;
      el.classList.remove('is-swap'); void el.offsetWidth;
      el.textContent = text; el.classList.add('is-swap');
    };
    const set = (i) => {
      if (i === active) return;
      active = i;
      nums.forEach((n, j) => n.classList.toggle('is-on', j === i));
      swap(title, items[i].dataset.title);
      swap(meta, items[i].dataset.meta);
      play(i);
    };
    return {
      load,
      update(vh) {
        const r = box(wrap);
        if (r.bottom < -vh || r.top > vh * 2) { if (loaded) items.forEach((it) => { const v = it.querySelector('.chapter-loop'); if (v) v.pause(); }); return; }
        load();
        // the stage grows out of the page as it arrives, then pins
        setVar(wrap, '--e', clamp(1 - r.top / vh, 0, 1).toFixed(3));
        const run = r.height - vh;
        const c = run > 0 ? clamp(-r.top / run, 0, 1) : 0;
        const n = items.length;
        const pos = c * n;                 // chapter j is centred when pos = j + 0.5
        // every value follows the scroll position directly, so a flick on a phone carries the film with it
        items.forEach((it, j) => {
          let d = pos - 0.5 - j;           // 0 = this chapter fills the screen; <0 still to come; >0 going
          if ((j === 0 && d < 0) || (j === n - 1 && d > 0)) d = 0;
          d = clamp(d, -1, 1.2);
          const a = d < 0 ? clamp(1 + (d + 0.18) / 0.42, 0, 1) : d > 1 ? 0 : 1;
          setVar(it, '--a', a.toFixed(3));
          setVar(it, '--k', d.toFixed(3));
          it.classList.toggle('is-off', a === 0);
        });
        const i = clamp(Math.round(pos - 0.5), 0, n - 1);
        fills.forEach((f, j) => setVar(f, '--fill', clamp(pos - j, 0, 1).toFixed(3)));
        if (r.top <= vh && r.bottom >= 0) { set(i); if (items[i].querySelector('.chapter-loop')?.paused) play(i); }
        else items.forEach((it) => { const v = it.querySelector('.chapter-loop'); if (v) v.pause(); });
      },
    };
  });
  // The photo reel: vertical scroll drives the strip sideways; each frame wakes as it crosses the centre.
  const reels = [...document.querySelectorAll('[data-reel]')].map((wrap) => {
    const track = wrap.querySelector('[data-reel-track]');
    const frames = [...wrap.querySelectorAll('[data-reel-frame]')];
    const idx = wrap.querySelector('[data-reel-i]');
    const fill = wrap.querySelector('[data-reel-fill]');
    let dist = 0, shown = 0, last = -1, stageTop = 0, stageLeft = 0, offs = [];
    const measure = () => {
      if (reduceMotion) return;
      dist = Math.max(0, track.scrollWidth - innerWidth);
      wrap.style.height = `${innerHeight + dist}px`;
      stageTop = parseFloat(getComputedStyle(wrap.firstElementChild).top) || 0;
      const tr = track.getBoundingClientRect();
      stageLeft = tr.left + shown * dist;
      offs = frames.map((f) => ({ l: f.offsetLeft, w: f.offsetWidth }));
    };
    measure();
    addEventListener('resize', measure);
    addEventListener('load', measure);
    track.querySelectorAll('img').forEach((im) => im.addEventListener('load', measure));
    return (vh) => {
      if (reduceMotion) return false;
      const r = box(wrap);
      if (r.bottom < -vh || r.top > vh * 1.5) return false;
      const p = dist ? clamp((stageTop - r.top) / dist, 0, 1) : 0;
      shown += (p - shown) * 0.18;
      if (Math.abs(p - shown) < 0.0005) shown = p;
      setTf(track, `translate3d(${(-shown * dist).toFixed(1)}px,0,0)`);
      setTf(fill, `scaleX(${shown.toFixed(3)})`);
      const mid = innerWidth / 2;
      let best = 0, bestD = 1e9;
      frames.forEach((f, i) => {
        const o = offs[i] || { l: 0, w: 0 };
        const c = clamp(((stageLeft + o.l - shown * dist + o.w / 2) - mid) / (innerWidth * 0.6), -1.2, 1.2);
        setVar(f, '--c', c.toFixed(3));
        if (Math.abs(c) < bestD) { bestD = Math.abs(c); best = i; }
      });
      if (best !== last) { last = best; idx.textContent = String(best + 1).padStart(2, '0'); }
      return shown !== p;
    };
  });

  // Without graphics acceleration, decoding video and scrolling compete for the same processor:
  // background clips hold their frame while the page moves and carry on the moment it stops.
  // Even a paused video is redrawn on every scrolled frame in software, so a still photo of the current frame
  // stands in for it while the page moves; it looks identical and costs next to nothing to move.
  if (lite) {
    let held = [], idle;
    const stills = new Map();
    const freeze = (v) => {
      v.pause();
      if (!v.videoWidth || v.readyState < 2) return;
      let img = stills.get(v);
      if (!img) {
        img = new Image();
        img.alt = ''; img.setAttribute('aria-hidden', 'true'); img.hidden = true; img.decoding = 'async';
        img.className = `${v.className} video-still`;
        v.after(img); stills.set(v, img);
      }
      // match the clip exactly as it sits now, without replaying its entrance
      const cs = getComputedStyle(v);
      Object.assign(img.style, { position: 'absolute', margin: '0', left: `${v.offsetLeft}px`, top: `${v.offsetTop}px`, width: `${v.offsetWidth}px`, height: `${v.offsetHeight}px`, objectFit: cs.objectFit, objectPosition: cs.objectPosition, transformOrigin: cs.transformOrigin, animation: 'none', transition: 'none', scale: cs.scale, translate: cs.translate, rotate: cs.rotate, transform: cs.transform, opacity: cs.opacity, filter: cs.filter });
      const w = Math.min(1920, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
      const show = (b) => {
        if (!b || !v.paused || !held.includes(v)) return;
        const url = URL.createObjectURL(b);
        img.onload = () => {
          if (img.__u) URL.revokeObjectURL(img.__u);
          img.__u = url;
          if (v.paused && held.includes(v)) { img.hidden = false; v.style.visibility = 'hidden'; }
        };
        img.src = url;
      };
      // the frame is copied and encoded away from the main thread where the browser allows it
      const grab = window.createImageBitmap ? createImageBitmap(v) : Promise.resolve(v);
      grab.then((src) => {
        if (!v.paused || !held.includes(v)) return;
        if (window.OffscreenCanvas) {
          const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(src, 0, 0, w, h);
          return c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }).then(show);
        }
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(src, 0, 0, w, h);
        c.toBlob(show, 'image/jpeg', 0.86);
      }).catch(() => {});
    };
    const thaw = (v) => {
      const img = stills.get(v);
      const show = () => { v.style.visibility = ''; if (img) img.hidden = true; };
      const r = v.getBoundingClientRect();
      if (!v.__covered && r.bottom > 0 && r.top < innerHeight) { playSafe(v); v.addEventListener('playing', show, { once: true }); setTimeout(show, 400); } else show();
    };
    const hold = () => {
      if (!holding) { holding = true; held = [...document.querySelectorAll('video')].filter((v) => v.id !== 'player-video' && !v.paused); held.forEach(freeze); }
      clearTimeout(idle);
      idle = setTimeout(() => {
        holding = false;
        const h = held; held = [];
        // chapter loops are restarted by the chapter logic itself, so a clip that has scrolled away stays paused
        h.forEach((v) => { if (v.classList.contains('chapter-loop')) { v.style.visibility = ''; const s = stills.get(v); if (s) s.hidden = true; } else thaw(v); });
        wanted.forEach((v) => { if (!h.includes(v) && !v.classList.contains('chapter-loop')) thaw(v); });
        wanted.clear();
        rerun();
      }, 180);
    };
    // a wheel turn arrives a frame before the page moves, so the stills are ready sooner
    window.addEventListener('scroll', hold, { passive: true });
    window.addEventListener('wheel', hold, { passive: true });
  }

  // Some phone browsers (in-app browsers inside TikTok, Instagram, Facebook; battery or data saver) won't start
  // even a silent clip until the visitor touches the page. On the first touch every clip is woken inside that
  // touch, then the usual rules decide which ones keep playing.
  const wake = () => {
    ['pointerup', 'touchend', 'click', 'keydown'].forEach((e) => window.removeEventListener(e, wake, true));
    chapterSets.forEach((c) => c.load && c.load());
    const clips = [...document.querySelectorAll('video')].filter((v) => v.id !== 'player-video' && (v.src || v.currentSrc));
    clips.forEach((v) => {
      if (!v.paused) return;
      const p = v.play();
      const settle = () => { if (v !== heroVideo || holding) { v.pause(); if (v === heroVideo) wanted.add(v); } };
      if (p && p.then) p.then(settle, () => {}); else settle();
    });
    setTimeout(() => {
      if (heroVideo && !reduceMotion) { const r = heroVideo.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) playSafe(heroVideo); else heroVideo.pause(); }
      rerun();
    }, 60);
  };
  if (!reduceMotion) ['pointerup', 'touchend', 'click', 'keydown'].forEach((e) => window.addEventListener(e, wake, { capture: true, passive: true }));

  // Once the wordmark is fully drawn its mask is no longer needed; dropping it saves redrawing it on every frame.
  const heroLogo = document.querySelector('.hero-logo');
  if (heroLogo) heroLogo.addEventListener('animationend', (e) => { if (e.animationName === 'mark-draw') heroLogo.classList.add('is-drawn'); });

  // Once the wordmark has settled, a soft sheen crosses it.
  if (!reduceMotion) {
    const sheen = document.querySelectorAll('[data-sheen]');
    if (sheen.length) setTimeout(() => sheen.forEach((a) => { try { a.beginElement(); } catch (e) {} }), 2800);
  }

  // a fine copper line across the top shows how far down the page you are
  const readLine = document.createElement('div');
  readLine.className = 'scroll-line'; readLine.setAttribute('aria-hidden', 'true');
  document.body.appendChild(readLine);
  const setRead = () => setVar(readLine, '--read', (scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)).toFixed(3));
  addEventListener('scroll', setRead, { passive: true }); setRead();

  // The edit: the playhead and timecode run along the timeline as the section passes.
  const edits = reduceMotion ? [] : [...document.querySelectorAll('[data-edit]')].map((sec) => {
    const suite = sec.querySelector('.suite');
    const tc = sec.querySelector('[data-edit-tc]');
    const v = sec.querySelector('.suite-loop');
    const two = (n) => String(n).padStart(2, '0');
    let loaded = false;
    return (vh) => {
      const r = box(suite);
      const on = r.bottom > 0 && r.top < vh;
      if (v) {
        if (on && !loaded) { loaded = true; v.src = phone ? v.dataset.srcMobile : v.dataset.src; v.addEventListener('playing', () => v.classList.add('is-playing')); }
        if (loaded) { if (on) { if (v.paused) playSafe(v); } else v.pause(); }
      }
      if (!on) return;
      const t = clamp((vh - r.top) / (vh + r.height), 0, 1);
      setVar(suite, '--t', t.toFixed(4));
      const frames = Math.round(t * 241 * 25);
      if (tc) tc.textContent = `00:${two(Math.floor(frames / 1500))}:${two(Math.floor(frames / 25) % 60)}:${two(frames % 25)}`;
    };
  });
  if (!reduceMotion) {
    let ticking = false;
    const update = () => {
      ticking = false;
      const vh = window.innerHeight;
      // the one live read happens before any writes: the footer is pinned, so its position can't be cached
      const fm = footerMark ? footerMark.getBoundingClientRect() : null;
      if (heroEl && heroMark) {
        const p = clamp(window.scrollY / (box(heroEl).height || vh), 0, 1);
        setVar(heroEl, '--p', p.toFixed(3));
      }
      footerReel(vh);
      for (const ch of chapterSets) ch.update(vh);
      for (const ed of edits) ed(vh);
      let again = false;
      for (const rl of reels) if (rl(vh)) again = true;
      if (again && !ticking) { ticking = true; requestAnimationFrame(update); }
      if (!lite) for (const el of drifters) {
        const r = box(el);
        if (r.bottom < -100 || r.top > vh + 100) continue;
        const t = clamp((r.top + r.height / 2 - vh / 2) / vh, -1, 1); // -1 above centre, 1 below
        setVar(el, '--drift', `${(t * -5).toFixed(1)}%`);
      }
      if (fm) {
        const f = clamp(1 - (fm.bottom - vh) / (vh * 0.6), 0, 1);
        setVar(footerMark, '--f', f.toFixed(3));
      }
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    rerun = onScroll;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
  }

  // The wordmark at the foot of the page plays the reel through its letters.
  // The footer sits pinned behind the page the whole time, so it plays only once the page has moved aside to show it.
  const footerEl = document.querySelector('.footer');
  const mainEl = document.querySelector('main');
  if (footerEl && (reduceMotion || !footerMark || !mainEl)) footerEl.classList.add('is-near');
  if (footerMark && footerEl && mainEl && !reduceMotion) {
    const reel = footerEl.querySelector('.footer-reel');
    let loaded = false, on = null;
    reel.__covered = true;
    footerReel = (vh) => {
      const show = box(mainEl).bottom < vh + 200;
      if (show === on) return;
      footerEl.classList.toggle('is-near', show);
      on = show; reel.__covered = !show;
      if (show) {
        if (!loaded) {
          loaded = true; reel.src = reel.dataset.src;
          reel.addEventListener('playing', () => footerEl.classList.add('is-playing'), { once: true });
        }
        playSafe(reel);
      } else if (loaded) { reel.pause(); wanted.delete(reel); }
    };
    rerun();
  }

  // ---------- film index: the frame shows the film you point at ----------
  document.querySelectorAll('[data-index]').forEach((index) => {
    const rows = [...index.querySelectorAll('.index-row')];
    const shots = [...index.querySelectorAll('.index-shot')];
    const set = (i) => {
      rows.forEach((r, j) => r.classList.toggle('is-active', j === i));
      shots.forEach((s, j) => s.classList.toggle('is-active', j === i));
    };
    rows.forEach((r, i) => {
      r.addEventListener('pointerenter', () => set(i));
      r.addEventListener('focusin', () => set(i));
    });
  });

  // ---------- pricing: pick photography, film or both ----------
  // ---------- the offer: a countdown by the second; when it runs out the full prices come back ----------
  const promoEl = document.querySelector('[data-promo]');
  const promoOn = () => !!promoEl && !root.classList.contains('promo-over');
  let onPromoOver = () => {};
  if (promoEl) {
    const end = Date.parse(JSON.parse(promoEl.textContent).ends);
    const clocks = [...document.querySelectorAll('[data-countdown]')];
    const pad = (n) => String(n).padStart(2, '0');
    const tick = () => {
      let s = Math.floor((end - Date.now()) / 1000);
      if (s <= 0) { root.classList.add('promo-over'); clocks.forEach((c) => { c.textContent = 'Offer ended'; }); onPromoOver(); return; }
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60); s -= m * 60;
      const str = `${d ? d + (d === 1 ? ' day ' : ' days ') : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
      clocks.forEach((c) => { if (c.textContent !== str) c.textContent = str; });
      setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    tick();
  }

  // ---------- the price card is the calculator: pick photo / film, add extras, the total follows ----------
  const money = (n) => '£' + Math.round(n).toLocaleString('en-GB');
  window.zenState = null;
  document.querySelectorAll('[data-offer]').forEach((offer) => {
    const data = JSON.parse(offer.querySelector('[data-offer-data]').textContent);
    const picks = [...offer.querySelectorAll('[data-pick]')];
    const extrasWrap = offer.querySelector('[data-extras]');
    const extras = [...offer.querySelectorAll('[data-extra]')];
    const words = offer.querySelector('[data-offer-words]');
    const price = offer.querySelector('[data-offer-price]');
    const text = offer.querySelector('[data-offer-text]');
    const totalEl = offer.querySelector('[data-offer-total]');
    const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
    let key = 'both', shown = data.both.n;
    const tween = (to) => {
      if (!totalEl) return;
      if (reduceMotion) { totalEl.textContent = money(to); shown = to; return; }
      const from = shown, t0 = performance.now();
      const step = (t) => { const k = Math.min(1, (t - t0) / 600); const e = 1 - Math.pow(1 - k, 3); totalEl.textContent = money(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); else shown = to; };
      requestAnimationFrame(step);
    };
    const isOn = (k) => picks.some((x) => x.dataset.pick === k && x.getAttribute('aria-pressed') === 'true');
    const total = () => {
      const film = isOn('film');
      if (extrasWrap) extrasWrap.hidden = !film;
      extras.forEach((x) => { x.disabled = !film; if (!film) x.checked = false; });
      const chosen = extras.filter((x) => x.checked);
      const o = data[key], on = promoOn();
      const sum = (on ? o.n : o.nFull ?? o.n) + chosen.reduce((t, x) => t + +(on ? x.dataset.price : x.dataset.full || x.dataset.price), 0);
      tween(sum);
      window.zenState = { pack: on ? o.pack : o.packFull || o.pack, extras: chosen.map((x) => (on ? x.value : x.dataset.valueFull || x.value)), total: sum };
      if (window.zenSync) window.zenSync(window.zenState);
    };
    const render = () => {
      const on = picks.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.pick);
      key = on.length === 2 ? 'both' : on[0];
      const o = data[key];
      const shownPrice = promoOn() ? o.price : o.full || o.price;
      if (o && price.textContent !== shownPrice) {
        words.textContent = o.words[0] + ' ';
        const em = document.createElement('em');
        em.textContent = o.words[1];
        words.appendChild(em);
        price.textContent = shownPrice;
        const was = offer.querySelector('[data-offer-was]'); if (was) was.textContent = o.full || '';
        text.textContent = o.text;
        restart(words, 'swap');
        restart(price, 'roll-in');
        if (window.zenType) window.zenType(em, 180);
      }
      total();
    };
    picks.forEach((b) => b.addEventListener('click', () => {
      const pressed = b.getAttribute('aria-pressed') === 'true';
      const others = picks.filter((x) => x !== b && x.getAttribute('aria-pressed') === 'true');
      if (pressed && !others.length) { picks.forEach((x) => x.setAttribute('aria-pressed', String(x !== b))); }
      else b.setAttribute('aria-pressed', String(!pressed));
      render();
    }));
    extras.forEach((x) => x.addEventListener('change', total));
    onPromoOver = render;
    total();
  });

  // ---------- film player ----------
  const player = document.getElementById('player');
  const video = document.getElementById('player-video');
  const title = document.getElementById('player-title');
  document.querySelectorAll('[data-film-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      video.src = btn.dataset.filmSrc;
      video.poster = btn.dataset.filmPoster || '';
      title.textContent = btn.dataset.filmTitle || '';
      if (heroVideo) heroVideo.pause();
      player.showModal();
      playSafe(video);
    });
  });
  player.addEventListener('close', () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (heroVideo && !reduceMotion) playSafe(heroVideo);
  });

  // ---------- photo viewer: cross-fades between photographs, arrows, keys and swipes ----------
  const lightbox = document.getElementById('lightbox');
  const lightImg = document.getElementById('lightbox-img');
  const lightCount = lightbox && lightbox.querySelector('[data-light-count]');
  let lightSet = [], lightAt = 0;
  const showPhoto = (i, dir = 0) => {
    lightAt = (i + lightSet.length) % lightSet.length;
    const b = lightSet[lightAt];
    const swap = () => { lightImg.src = b.dataset.photo; lightImg.alt = b.dataset.alt || ''; lightImg.style.setProperty('--dir', dir); lightImg.classList.remove('is-out'); lightImg.classList.add('is-in'); };
    if (dir && !reduceMotion) { lightImg.classList.remove('is-in'); lightImg.style.setProperty('--dir', dir); lightImg.classList.add('is-out'); setTimeout(swap, 220); } else swap();
    if (lightCount) lightCount.textContent = lightSet.length > 1 ? `${String(lightAt + 1).padStart(2, '0')} / ${String(lightSet.length).padStart(2, '0')}` : '';
  };
  document.querySelectorAll('button[data-photo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.closest('[data-reel], .stagger, section') || document;
      lightSet = [...group.querySelectorAll('button[data-photo]')];
      lightbox.classList.toggle('is-single', lightSet.length < 2);
      showPhoto(lightSet.indexOf(btn));
      lightbox.showModal();
    });
  });
  if (lightbox) {
    lightbox.querySelector('[data-light-prev]').addEventListener('click', () => showPhoto(lightAt - 1, -1));
    lightbox.querySelector('[data-light-next]').addEventListener('click', () => showPhoto(lightAt + 1, 1));
    lightbox.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') showPhoto(lightAt + 1, 1); if (e.key === 'ArrowLeft') showPhoto(lightAt - 1, -1); });
    let sx = null;
    lightbox.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    lightbox.addEventListener('touchend', (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) showPhoto(lightAt + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); sx = null; });
  }
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  // ---------- "Check your date" and friends pre-select the enquiry type ----------
  const select = document.getElementById('enquiry-type');
  document.querySelectorAll('[data-enquiry]').forEach((a) => {
    a.addEventListener('click', () => {
      if (!select) return;
      const opt = [...select.options].find((o) => o.value === a.dataset.enquiry);
      if (opt) select.value = opt.value;
    });
  });

  // ---------- business packages pre-select "What do you need?" ----------
  const need = document.querySelector('select[name="need"]');
  document.querySelectorAll('[data-need]').forEach((a) => {
    a.addEventListener('click', () => {
      if (!need || !a.dataset.need) return;
      const opt = [...need.options].find((o) => o.value === a.dataset.need);
      if (opt) need.value = opt.value;
    });
  });

  // ---------- the enquiry form carries the estimate from the price card ----------
  const calc = document.querySelector('[data-calc]');
  if (calc) {
    const pick = calc.querySelector('[data-calc-pick]');
    const totalEl = calc.querySelector('[data-calc-total]');
    const fPack = calc.querySelector('[data-calc-package]');
    const fExtras = calc.querySelector('[data-calc-extras]');
    const fEst = calc.querySelector('[data-calc-estimate]');
    const change = calc.querySelector('[data-calc-change]');
    if (change && !document.querySelector('[data-offer]')) change.href = '/#pricing';
    const label = (v) => v.replace(/\s*\(.*\)$/, '');
    window.zenSync = (st) => {
      pick.textContent = [label(st.pack), ...st.extras.map(label)].join(' + ');
      totalEl.textContent = money(st.total);
      fPack.value = st.pack;
      fExtras.value = st.extras.join(', ');
      fEst.value = [st.pack, ...st.extras].join(' + ') + ' = ' + money(st.total);
    };
    window.zenSync(window.zenState || { pack: calc.dataset.defaultPack, extras: [], total: +calc.dataset.defaultTotal });
    // only weddings need it
    const type = document.getElementById('enquiry-type');
    const showCalc = () => { const off = type && type.value !== 'Wedding'; calc.hidden = off; [fPack, fExtras, fEst].forEach((f) => { f.disabled = off; }); };
    if (type) { type.addEventListener('change', showCalc); showCalc(); }
  }

  // ---------- enquiry form: send without leaving the page (falls back to /thank-you/ without JS) ----------
  const form = document.querySelector('.contact-form');
  if (form) {
    const status = form.querySelector('.form-status');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Sending…';
      try {
        const res = await fetch('/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(new FormData(form)).toString(),
        });
        if (!res.ok) throw new Error(res.status);
        form.querySelectorAll('label, .field-row, button').forEach((el) => { el.hidden = true; });
        status.textContent = window.ZEN_THANKS || 'Thank you, we will be in touch soon.';
        status.hidden = false;
      } catch {
        btn.disabled = false;
        btn.textContent = 'Send enquiry';
        status.textContent = 'Sorry, that didn’t send. Please try again, or email us directly.';
        status.hidden = false;
      }
    });
  }
})();
