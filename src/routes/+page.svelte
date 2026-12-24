<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke, convertFileSrc } from '@tauri-apps/api/core';
  import { listen } from '@tauri-apps/api/event';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { open } from '@tauri-apps/plugin-dialog';
  import Glass from '../lib/Glass.svelte';
  import Tools from '../lib/Tools.svelte';
  import Trim from '../lib/Trim.svelte';

  type Info = {
    duration: number; width: number; height: number; text_subs: boolean; size: number;
    codec: string; pix_fmt: string; vfr: boolean; rotated: boolean; has_audio: boolean;
  };
  type Row = Info & {
    path: string; out: string; est: number; out_size: number | null;
    status: string; thumb: string | null; crf: number | null;
  };
  type Cfg = {
    quality: 'lossless' | 'visual' | 'max'; codec: string; preset: string;
    all_audio: boolean; subs: boolean; audio_kbps: number; target_mb: number | null;
  };
  type Done = { index: number; out_size: number; crf: number; out: string };

  const DEF: Cfg = {
    quality: 'visual', codec: 'H.264', preset: 'slow',
    all_audio: false, subs: true, audio_kbps: 160, target_mb: null
  };
  const PROFILES: { name: string; patch: Partial<Cfg> }[] = [
    { name: 'Telegram ≤50 МБ', patch: { quality: 'max', codec: 'H.264', target_mb: 50, audio_kbps: 128 } },
    { name: 'Визуально без потерь', patch: { quality: 'visual', codec: 'H.264', target_mb: null, audio_kbps: 160 } },
    { name: 'iPhone / совместимость', patch: { quality: 'visual', codec: 'H.264', preset: 'medium', target_mb: null } },
    { name: 'Архив без потерь', patch: { quality: 'lossless', codec: 'H.264', preset: 'slow', target_mb: null } },
    { name: 'Минимум (AV1)', patch: { quality: 'max', codec: 'AV1', preset: 'slow', target_mb: null } }
  ];
  const QUALITIES: [Cfg['quality'], string][] = [
    ['lossless', 'Без потерь'], ['visual', 'Визуально без потерь'], ['max', 'Макс. сжатие']
  ];

  let files = $state<Row[]>([]);
  let cfg = $state<Cfg>({ ...DEF });
  type View = 'main' | 'edit' | 'settings';
  const NAV: { id: View; label: string; icon: string }[] = [
    { id: 'main', label: 'Сжатие', icon: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5' },
    { id: 'edit', label: 'Редактирование', icon: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8.5 8 20 18M8.5 16 20 6' },
    { id: 'settings', label: 'Настройки', icon: 'M4 7h9M19 7h1M4 17h1M11 17h9M19 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M11 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0' }
  ];
  let view = $state<View>('main');
  let tab = $state<'trim' | 'tools'>('trim');
  let side = $state(localStorage.getItem('squeeze.side') !== 'off');
  function toggleSide() {
    side = !side;
    localStorage.setItem('squeeze.side', side ? 'on' : 'off');
  }
  let dragging = $state(false);
  let running = $state(false);
  let progress = $state(0);
  let status = $state('Готово к работе');
  let compare = $state<Row | null>(null);
  let pos = $state(50);
  let origV = $state<HTMLVideoElement | null>(null);
  let compV = $state<HTMLVideoElement | null>(null);

  const win = getCurrentWindow();
  const factor = $derived({ visual: 0.3, max: 0.18, lossless: 1.45 }[cfg.quality]);

  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  function human(n: number) {
    if (!n) return '—';
    let v = n;
    for (const u of ['Б', 'КБ', 'МБ', 'ГБ']) {
      if (v < 1024) return `${u === 'Б' ? Math.round(v) : v.toFixed(1)} ${u}`;
      v /= 1024;
    }
    return `${v.toFixed(1)} ТБ`;
  }
  function time(s: number) {
    if (!s || s < 0) return '—';
    const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
    return s < 3600
      ? `${two(s / 60)}:${two(s % 60)}`
      : `${Math.floor(s / 3600)}:${two((s % 3600) / 60)}:${two(s % 60)}`;
  }
  function delta(f: Row) {
    const t = f.out_size ?? f.est;
    if (!t) return '—';
    const d = (1 - t / Math.max(f.size, 1)) * 100;
    return `${d >= 0 ? '−' : '+'}${Math.abs(d).toFixed(0)}%`;
  }
  function badges(f: Row) {
    const b: string[] = [];
    if (['hevc', 'h265', 'av1'].includes(f.codec)) b.push(f.codec.toUpperCase());
    if (f.pix_fmt?.includes('10')) b.push('10 bit');
    if (f.vfr) b.push('VFR');
    if (f.rotated) b.push('Поворот');
    return b;
  }

  async function addFiles(paths: string[]) {
    if (running) { status = 'Дождитесь конца сжатия, чтобы добавить файлы'; return; }
    let added = 0;
    for (const path of paths) {
      if (files.some(f => f.path === path)) continue;
      let info: Info;
      try { info = await invoke<Info>('probe_video', { path }); } catch { continue; }
      if (!info.width || !info.height || files.some(f => f.path === path)) continue;
      files.push({
        path, out: '', ...info, est: info.size * factor,
        status: 'ожидает', out_size: null, thumb: null, crf: null
      });
      added++;
      invoke<string | null>('make_thumb', { path, duration: info.duration })
        .then(data => {
          const f = files.find(x => x.path === path);
          if (f && data) f.thumb = data;
        })
        .catch(() => {});
    }
    if (added) status = `Добавлено файлов: ${added}`;
    else if (paths.length) status = 'Пропущено (не видео или уже в очереди)';
  }

  async function pick() {
    const res = await open({
      multiple: true,
      filters: [{ name: 'Видео', extensions: [
        'mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'ts', 'mts', '3gp', 'flv', 'wmv', 'hevc', 'mpg', 'mpeg'
      ] }]
    });
    const paths = Array.isArray(res) ? res : res ? [res] : [];
    if (paths.length) await addFiles(paths);
  }

  function set<K extends keyof Cfg>(k: K, v: Cfg[K]) {
    cfg[k] = v;
    // «Без потерь» несовместимо с AV1 и лимитом размера
    if (cfg.quality === 'lossless') {
      if (k === 'quality') {
        if (cfg.codec === 'AV1') cfg.codec = 'H.264';
        cfg.target_mb = null;
      } else if (cfg.codec === 'AV1' || cfg.target_mb != null) {
        cfg.quality = 'visual';
      }
    }
    for (const f of files) if (f.out_size == null) f.est = f.size * factor;
    localStorage.setItem('squeeze.cfg', JSON.stringify(cfg));
  }
  function applyProfile(p: (typeof PROFILES)[number]) {
    for (const [k, v] of Object.entries(p.patch)) set(k as keyof Cfg, v as never);
    status = `Профиль: ${p.name}`;
  }

  async function start() {
    if (running) return;
    const jobs = files
      .map((f, index) => ({ f, index }))
      .filter(({ f }) => f.status !== 'готово')
      .map(({ f, index }) => ({
        index, path: f.path, out: '', duration: f.duration, width: f.width,
        height: f.height, text_subs: f.text_subs, size: f.size
      }));
    if (!jobs.length) return;
    view = 'main'; running = true; progress = 0;
    status = `Сжимаем ${jobs.length} файл(ов)…`;
    try { await invoke('start_compress', { jobs, cfg }); }
    catch (e) { status = `Ошибка: ${e}`; }
    finally {
      running = false;
      if (status === 'Отмена…') status = 'Отменено';
    }
  }
  async function cancel() { status = 'Отмена…'; await invoke('cancel'); }
  function clear() {
    if (running) return;
    files = []; progress = 0; status = 'Очередь очищена';
  }
  function remove(i: number) { if (!running) files.splice(i, 1); }

  async function checkSsim(f: Row) {
    status = 'Считаем SSIM…';
    try {
      const s = await invoke<number | null>('ssim_check', { orig: f.path, compressed: f.out });
      status = s == null ? 'SSIM: не удалось посчитать' : `SSIM: ${s.toFixed(4)} (1.0000 = идентично)`;
    } catch (e) { status = `SSIM: ${e}`; }
  }

  function openCompare(f: Row) {
    compare = f; pos = 50;
    setTimeout(() => {
      origV?.play().catch(() => {});
      compV?.play().catch(() => {});
    }, 60);
  }
  function syncTime() {
    if (origV && compV && Math.abs(origV.currentTime - compV.currentTime) > 0.12)
      compV.currentTime = origV.currentTime;
  }

  onMount(() => {
    try {
      const saved = localStorage.getItem('squeeze.cfg');
      if (saved) cfg = { ...DEF, ...JSON.parse(saved) };
      if (cfg.quality === 'lossless') set('quality', 'lossless');
    } catch {}
    import('../lib/eclipse.js');

    let dead = false;
    let cleanups: Array<() => void> = [];
    Promise.all([
      win.onDragDropEvent(e => {
        const d = e.payload;
        if (d.type === 'enter' || d.type === 'over') dragging = true;
        else {
          dragging = false;
          if (d.type === 'drop') addFiles(d.paths);
        }
      }),
      listen<number>('compress://progress', e => { progress = e.payload; }),
      listen<string>('compress://status', e => { status = e.payload; }),
      listen<[number, string]>('compress://row', e => {
        const [i, s] = e.payload;
        if (files[i]) files[i].status = s;
      }),
      listen<Done>('compress://done', e => {
        const d = e.payload, f = files[d.index];
        if (!f) return;
        f.out = d.out; f.out_size = d.out_size; f.crf = d.crf; f.status = 'готово';
        status = `Готово · ${human(f.size)} → ${human(d.out_size)} (${delta(f)}) · CRF ${d.crf}`;
      })
    ]).then(fns => {
      if (dead) fns.forEach(fn => fn());
      else cleanups = fns;
    });
    return () => { dead = true; cleanups.forEach(fn => fn()); };
  });

  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey && e.code === 'KeyO') { e.preventDefault(); pick(); }
    else if (e.ctrlKey && e.code === 'Comma') { e.preventDefault(); view = view === 'settings' ? 'main' : 'settings'; }
    else if (e.key === 'Escape') { if (compare) compare = null; else if (view === 'settings') view = 'main'; }
    else if (e.code === 'Space' && view === 'main' && !e.repeat && !compare
      && !(e.target instanceof Element && e.target.closest('button,input'))) {
      e.preventDefault();
      if (running) cancel(); else start();
    }
  }
</script>

<svelte:window onkeydown={onKey} />
<div class="aurora"></div><div class="vignette"></div>

<div class="layout">
<aside class="sidebar glass {side ? '' : 'closed'}" inert={!side}>
  <div class="glass-inner">
    <div class="brand" data-tauri-drag-region>
      <h1 data-tauri-drag-region>Squeeze</h1>
      <p data-tauri-drag-region>Работа с видео · FFmpeg</p>
    </div>
    <nav class="nav">
      {#each NAV as n}
        <button class={view === n.id ? 'on' : ''} aria-current={view === n.id ? 'page' : undefined}
                onclick={() => view = n.id}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={n.icon} /></svg>{n.label}
        </button>
      {/each}
    </nav>
  </div>
</aside>
<div class="shell">
  <header class="titlebar" data-tauri-drag-region>
    <div class="title-left" data-tauri-drag-region>
      <button class="icon-btn side-btn" title={side ? 'Скрыть панель' : 'Показать панель'}
              aria-label={side ? 'Скрыть панель' : 'Показать панель'} aria-expanded={side} onclick={toggleSide}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M9 4v16" /></svg>
      </button>
      <strong data-tauri-drag-region>{NAV.find(n => n.id === view)?.label}</strong>
      {#if view === 'edit'}
        <div class="seg">
          <button class={tab === 'trim' ? 'on' : ''} onclick={() => tab = 'trim'}>Обрезка</button>
          <button class={tab === 'tools' ? 'on' : ''} onclick={() => tab = 'tools'}>Комбайн</button>
        </div>
      {/if}
    </div>
    <div class="win-tools">
      <div class="theme">
        <label class="toggle">
          <input class="toggle__input" type="checkbox" role="switch" aria-label="Тёмная тема" checked>
          <span class="toggle__track"></span>
          <svg class="toggle__hint toggle__hint--sun" viewBox="-100 -100 200 200" aria-hidden="true">
            <circle r="38"/>
            <path d="M0-61V-80M0 61V80M-61 0H-80M61 0H80M-43-43-57-57M43-43 57-57M-43 43-57 57M43 43 57 57"/>
          </svg>
          <svg class="toggle__hint toggle__hint--moon" viewBox="-100 -100 200 200" aria-hidden="true">
            <path d="M2-55A55 55 0 1 0 55 2C55-6 48-7 43-2C20 15-12-8-3-36C0-44 13-54 2-55Z"/>
          </svg>
          <span class="toggle__thumb">
            <svg class="toggle__gleam" viewBox="0 0 590 476" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="gleam-arc" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#fff" stop-opacity="0"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
                <linearGradient id="gleam-wedge" x1="0.3" y1="0.2" x2="0.7" y2="1"><stop stop-color="#fff" stop-opacity="0.22"/><stop offset="1" stop-color="#fffaf2" stop-opacity="0.4"/></linearGradient>
                <radialGradient id="gleam-soft"><stop stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
              </defs>
              <g class="toggle__gleam-arc"><path d="M20 214C40 104 120 36 262 20C146 52 66 116 20 214Z" fill="url(#gleam-arc)"/><ellipse cx="270" cy="70" rx="210" ry="62" fill="url(#gleam-soft)" opacity="0.55"/></g>
              <g class="toggle__gleam-side"><ellipse cx="72" cy="326" rx="62" ry="104" fill="url(#gleam-soft)" opacity="0.6"/></g>
              <g class="toggle__gleam-wedge"><path d="M200 440C196 424 214 408 240 394L470 268C515 244 552 240 566 262C566 372 486 452 380 454H222C208 454 202 450 200 440Z" fill="url(#gleam-wedge)"/><path d="M334 454C334 398 420 316 566 262C566 372 486 452 380 454Z" fill="#fff" opacity="0.07"/></g>
            </svg>
            <span class="toggle__corona"></span>
            <svg class="toggle__rays" viewBox="-100 -100 200 200" aria-hidden="true">
              <path d="M0-61V-80M0 61V80M-61 0H-80M61 0H80M-43-43-57-57M43-43 57-57M-43 43-57 57M43 43 57 57"/>
            </svg>
            <span class="toggle__shadow"></span>
            <span class="toggle__body"></span>
            <span class="toggle__flare"></span>
          </span>
        </label>
        <button class="system" type="button" aria-pressed="false" aria-label="Следовать системе" title="Следовать системе">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12.5" rx="2.4"/><path d="M12 16.5V20M8.5 20H15.5"/></svg>
        </button>
      </div>
      <button class="win-dot min" title="Свернуть" aria-label="Свернуть" onclick={() => win.minimize()}></button>
      <button class="win-dot close" title="Закрыть" aria-label="Закрыть" onclick={() => win.close()}></button>
    </div>
  </header>

  {#if view === 'main'}
  <div class="view view-enter">
    <Glass cls="dropzone {dragging ? 'drag' : ''}">
      <button class="dz-btn" onclick={pick}>
        <span class="dz-ico">{dragging ? '✨' : '📥'}</span>
        <span class="dz-title">{dragging ? 'Отпустите — добавим в очередь' : 'Перетащите видео сюда'}</span>
        <span class="dz-sub">или нажмите · Ctrl+O · телефон / камера / интернет</span>
      </button>
    </Glass>

    <Glass cls="queue">
      <div class="q-head">
        <strong>Очередь</strong><span class="count">{files.length} файл(ов)</span>
        <span class="spacer"></span>
        <button class="ghost" onclick={clear} disabled={running || !files.length}>Очистить</button>
      </div>
      <div class="rows">
        {#each files as f, i (f.path)}
          <div class="row">
            {#if f.thumb}<img class="thumb" src={f.thumb} alt="" />
            {:else}<div class="thumb thumb-ph">▣</div>{/if}
            <div class="rmeta">
              <div class="rname" title={f.path}>{baseName(f.path)}</div>
              <div class="rsub {f.status === 'готово' ? 'ok' : f.status === 'ошибка' ? 'err' : ''}">
                <span>{human(f.size)} → {f.out_size == null ? '≈ ' : ''}{human(f.out_size ?? f.est)} · {f.width}×{f.height} · {time(f.duration)} · {f.status}</span>
                {#each badges(f) as b}<span class="tag">{b}</span>{/each}
              </div>
            </div>
            <div class="badge {f.status === 'готово' ? 'ok' : ''}">{delta(f)}</div>
            {#if f.status === 'готово'}
              <button class="ghost" title="До/После" onclick={() => openCompare(f)}>⇆</button>
              <button class="ghost" title="Сравнить с оригиналом" onclick={() => checkSsim(f)}>SSIM</button>
              <button class="ghost" title="Показать в папке" onclick={() => invoke('reveal', { path: f.out })}>↗</button>
            {/if}
            <button class="x" aria-label="Убрать из очереди" disabled={running} onclick={() => remove(i)}>×</button>
          </div>
        {:else}
          <div class="empty">Файлов пока нет</div>
        {/each}
      </div>
    </Glass>

    <div class="footer">
      <div class="progress"><i style="width:{progress * 100}%"></i></div>
      <div class="status" title={status}>{status}</div>
      <div class="actions">
        <button class="btn" onclick={cancel} disabled={!running}>Отмена</button>
        <button class="btn primary" onclick={start} disabled={running || !files.length}>
          {running ? 'Сжимаем…' : 'Сжать'}
        </button>
      </div>
    </div>
  </div>
  {:else if view === 'edit'}
    {#if tab === 'trim'}
      <Trim {files} {progress} bind:running bind:status oncancel={cancel} onpick={pick} />
    {:else}
      <Tools {files} {progress} bind:running bind:status
             onback={() => tab = 'trim'} oncancel={cancel} onpick={pick} />
    {/if}
  {:else}
  <div class="view view-enter">
    <div class="settings">
      <Glass cls="card">
        <h3>Профили <span class="hint-title">одним кликом</span></h3>
        <div class="seg">
          {#each PROFILES as p}<button onclick={() => applyProfile(p)}>{p.name}</button>{/each}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Качество <span class="hint-title">баланс размера и картинки</span></h3>
        <div class="seg">
          {#each QUALITIES as [k, l]}
            <button class={cfg.quality === k ? 'on' : ''} onclick={() => set('quality', k)}>{l}</button>
          {/each}
        </div>
        <div class="note">
          {cfg.quality === 'lossless' ? 'Видео без потерь · файл может вырасти · недоступно для AV1 и лимита размера'
            : cfg.quality === 'visual' ? 'CRF 16 · рекомендуемый режим'
            : 'CRF 20 · файл меньше, отличия заметны в основном при приближении'}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Ограничить размер <span class="hint-title">влезть в лимит Telegram / почты</span></h3>
        <div style="display:flex;align-items:center;gap:10px;margin-top:10px">
          <input type="number" min="1" step="1" placeholder="не задан" aria-label="Лимит в мегабайтах"
                 value={cfg.target_mb ?? ''}
                 oninput={e => set('target_mb', Number(e.currentTarget.value) || null)} />
          <span class="note" style="margin:0">МБ · подбор CRF в несколько проходов</span>
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Кодек <span class="hint-title">H.264 — совместимость · H.265/AV1 — меньше</span></h3>
        <div class="seg">
          {#each ['H.264', 'H.265', 'AV1'] as k}
            <button class={cfg.codec === k ? 'on' : ''} onclick={() => set('codec', k)}>{k}</button>
          {/each}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Скорость / эффективность <span class="hint-title">медленнее = лучше сжатие</span></h3>
        <div class="seg">
          {#each ['medium', 'slow', 'veryslow'] as k}
            <button class={cfg.preset === k ? 'on' : ''} onclick={() => set('preset', k)}>{k}</button>
          {/each}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Аудио и субтитры</h3>
        <div class="note">Аудио: {cfg.audio_kbps} kbps · AAC</div>
        <input type="range" min="96" max="320" step="16" value={cfg.audio_kbps} aria-label="Битрейт аудио"
               oninput={e => set('audio_kbps', Number(e.currentTarget.value))} />
        <div class="checks">
          <label><input type="checkbox" checked={cfg.all_audio}
                 onchange={e => set('all_audio', e.currentTarget.checked)} /> Все аудиодорожки</label>
          <label><input type="checkbox" checked={cfg.subs}
                 onchange={e => set('subs', e.currentTarget.checked)} /> Текстовые субтитры</label>
        </div>
      </Glass>

      <Glass cls="card">
        <div class="note" style="margin:0">
          <b>Ctrl+O</b> добавить · <b>Space</b> старт/отмена · <b>Ctrl+,</b> настройки · <b>Esc</b> назад
        </div>
      </Glass>
    </div>
  </div>
  {/if}
</div>
</div>

{#if compare}
<div class="modal-bg">
  <Glass cls="modal">
    <div class="modal-head">
      <strong style="font-size:15px">До / После</strong>
      <span class="note" style="margin:0">{baseName(compare.path)}</span>
      <span class="spacer"></span>
      <button class="ghost" onclick={() => compare = null}>Закрыть ✕</button>
    </div>
    <div class="ba-stage">
      <video bind:this={origV} src={convertFileSrc(compare.path)} muted loop playsinline ontimeupdate={syncTime}></video>
      <div class="ba-top" style="clip-path:inset(0 0 0 {pos}%)">
        <video bind:this={compV} src={convertFileSrc(compare.out)} muted loop playsinline></video>
      </div>
      <span class="ba-label l">ОРИГИНАЛ · {human(compare.size)}</span>
      <span class="ba-label r">СЖАТО · {human(compare.out_size ?? 0)} · {delta(compare)} · CRF {compare.crf}</span>
      <div class="ba-line" style="left:{pos}%"><span>⇆</span></div>
      <input class="ba-range" type="range" min="0" max="100" step="0.1" aria-label="Граница сравнения" bind:value={pos} />
    </div>
    <div class="ba-foot">
      <span>Тяни ползунок · видео синхронизированы</span>
      <button class="ghost" onclick={() => invoke('reveal', { path: compare!.out })}>Открыть папку ↗</button>
    </div>
  </Glass>
</div>
{/if}
