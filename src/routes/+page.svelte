<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke, convertFileSrc } from '@tauri-apps/api/core';
  import { listen } from '@tauri-apps/api/event';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { open } from '@tauri-apps/plugin-dialog';
  import Glass from '../lib/Glass.svelte';
  import Tools, { usePreset } from '../lib/Tools.svelte';
  import Trim, { openTrim } from '../lib/Trim.svelte';
  import Help from '../lib/Help.svelte';
  import { DEF, GROUPS, TASKS, type Cfg, type Task } from '../lib/tasks';
  import { build, defaults, type Job, type Opts } from '../lib/tools';

  type Info = {
    duration: number; width: number; height: number; text_subs: boolean; size: number;
    codec: string; pix_fmt: string; vfr: boolean; rotated: boolean; has_audio: boolean;
  };
  type Row = Info & {
    path: string; out: string; out_size: number | null; status: string; error: string;
    thumb: string | null; crf: number | null; done: string;
  };
  type Done = { index: number; out_size: number; crf: number; out: string };
  type Result = { name: string; out: string | null; error: string | null };
  type View = 'main' | 'edit' | 'settings' | 'help';

  const NAV: { id: View; label: string; icon: string }[] = [
    { id: 'main', label: 'Сжатие', icon: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5' },
    { id: 'edit', label: 'Редактирование', icon: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8.5 8 20 18M8.5 16 20 6' },
    { id: 'settings', label: 'Настройки', icon: 'M4 7h9M19 7h1M4 17h1M11 17h9M19 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M11 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0' },
    { id: 'help', label: 'Справка', icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01' }
  ];
  const QUALITIES: [Cfg['quality'], string][] = [
    ['max', 'Меньше размер'], ['visual', 'Почти без потерь'], ['lossless', 'Без потерь']
  ];
  const CODECS: [string, string][] = [
    ['H.264', 'H.264 · откроется везде'], ['H.265', 'H.265 · меньше размер'], ['AV1', 'AV1 · ещё меньше, новый']
  ];
  const SPEEDS: [string, string][] = [
    ['medium', 'Быстрее'], ['slow', 'Обычно'], ['veryslow', 'Тщательно, долго']
  ];

  const savedTask = TASKS.find(t => t.id === localStorage.getItem('squeeze.task')) ?? TASKS[0];
  let files = $state<Row[]>([]);
  let cfg = $state<Cfg>({ ...DEF });
  let action = $state(savedTask.id);
  let group = $state(savedTask.group);
  let view = $state<View>('main');
  let tab = $state<'trim' | 'tools'>('trim');
  let side = $state(localStorage.getItem('squeeze.side') !== 'off');
  let dragging = $state(false);
  let running = $state(false);
  let progress = $state(0);
  let status = $state('Добавьте видео и выберите, что сделать');
  let compare = $state<Row | null>(null);
  let pos = $state(50);
  let origV = $state<HTMLVideoElement | null>(null);
  let compV = $state<HTMLVideoElement | null>(null);
  let runKey = '';
  let stopped = false;

  const win = getCurrentWindow();
  const task = $derived(TASKS.find(t => t.id === action) ?? TASKS[0]);
  // Готовый вариант накладывается поверх своих настроек, не изменяя их
  const active = $derived<Cfg>({ ...cfg, ...task.cfg });
  const key = $derived(task.tool ? task.id : JSON.stringify(active));
  const pending = $derived(files.filter(f => f.done !== key));
  const factor = $derived({ visual: 0.3, max: 0.18, lossless: 1.45 }[active.quality]);

  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  function count(n: number) {
    const d = n % 10, h = n % 100;
    const word = d === 1 && h !== 11 ? 'файл' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'файла' : 'файлов';
    return `${n} ${word}`;
  }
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
  function estimate(f: Row) {
    const n = f.size * factor;
    return active.target_mb ? Math.min(n, active.target_mb * 1024 * 1024) : n;
  }
  function delta(f: Row) {
    const t = f.out_size ?? estimate(f);
    if (!t) return '—';
    const d = (1 - t / Math.max(f.size, 1)) * 100;
    return `${d >= 0 ? '−' : '+'}${Math.abs(d).toFixed(0)}%`;
  }
  function sizeText(f: Row) {
    if (f.out_size != null) return `${human(f.size)} → ${human(f.out_size)}`;
    return task.tool || f.status === 'готово' ? human(f.size) : `${human(f.size)} → ≈ ${human(estimate(f))}`;
  }

  function toggleSide() {
    side = !side;
    localStorage.setItem('squeeze.side', side ? 'on' : 'off');
  }
  function choose(id: string) {
    action = id;
    group = TASKS.find(t => t.id === id)?.group ?? 'compress';
    localStorage.setItem('squeeze.task', id);
  }
  function customize(t: Task) {
    if (t.tool) {
      usePreset(t.tool);
      tab = 'tools'; view = 'edit';
    } else {
      cfg = { ...cfg, ...t.cfg };
      localStorage.setItem('squeeze.cfg', JSON.stringify(cfg));
      choose('custom');
      view = 'settings';
    }
  }
  function trim(f: Row) { openTrim(f.path); tab = 'trim'; view = 'edit'; }

  async function addFiles(paths: string[]) {
    if (running) { status = 'Дождитесь окончания, чтобы добавить файлы'; return; }
    let added = 0;
    for (const path of paths) {
      if (files.some(f => f.path === path)) continue;
      let info: Info;
      try { info = await invoke<Info>('probe_video', { path }); } catch { continue; }
      if (!info.width || !info.height || files.some(f => f.path === path)) continue;
      files.push({
        path, out: '', ...info, status: 'ожидает', error: '',
        out_size: null, thumb: null, crf: null, done: ''
      });
      added++;
      invoke<string | null>('make_thumb', { path, duration: info.duration })
        .then(data => {
          const f = files.find(x => x.path === path);
          if (f && data) f.thumb = data;
        })
        .catch(() => {});
    }
    if (added) status = `Добавлено: ${count(added)}`;
    else if (paths.length) status = 'Не добавлено: это не видео или файл уже в списке';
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
    localStorage.setItem('squeeze.cfg', JSON.stringify(cfg));
    choose('custom');
  }

  async function compress(list: Row[]) {
    const jobs = list.map(f => ({
      index: files.indexOf(f), path: f.path, out: '', duration: f.duration, width: f.width,
      height: f.height, text_subs: f.text_subs, size: f.size
    }));
    await invoke('start_compress', { jobs, cfg: active });
  }
  async function runTool(list: Row[], patch: Opts) {
    const jobs: Job[] = [], rows: Row[] = [];
    for (const f of list) {
      f.error = ''; f.out = ''; f.out_size = null; f.crf = null; f.done = '';
      try {
        const o: Opts = { ...defaults(), ...patch };
        if (f.duration && Number(o.start) >= f.duration) o.start = '';
        jobs.push(build(f, o)); rows.push(f);
        f.status = 'в работе';
      } catch (e) {
        f.status = 'ошибка';
        f.error = e instanceof Error ? e.message : String(e);
      }
    }
    let ok = 0;
    try {
      const results = jobs.length ? await invoke<Result[]>('run_tool', { jobs }) : [];
      rows.forEach((f, i) => {
        const r = results[i];
        if (r?.out) { f.out = r.out; f.status = 'готово'; f.done = runKey; ok++; }
        else if (!r || r.error === 'отменено') f.status = 'отменено';
        else { f.status = 'ошибка'; f.error = r.error ?? ''; }
      });
    } catch (e) {
      for (const f of rows) f.status = 'ошибка';
      throw e;
    }
    status = `Готово: ${ok} из ${list.length}`;
  }
  async function start() {
    if (running || !pending.length) return;
    const list = pending;
    runKey = key; stopped = false;
    running = true; progress = 0; status = 'Начинаем…';
    try {
      if (task.tool) await runTool(list, task.tool);
      else await compress(list);
    } catch (e) { status = `Ошибка: ${e}`; }
    finally {
      running = false;
      if (stopped) status = 'Отменено';
    }
  }
  async function cancel() { stopped = true; status = 'Отменяем…'; await invoke('cancel'); }
  function clear() {
    if (running) return;
    files = []; progress = 0; status = 'Список очищен';
  }
  function remove(f: Row) { if (!running) files.splice(files.indexOf(f), 1); }

  async function checkSsim(f: Row) {
    status = 'Сравниваем с оригиналом…';
    try {
      const s = await invoke<number | null>('ssim_check', { orig: f.path, compressed: f.out });
      status = s == null ? 'Не удалось сравнить' : `Сходство SSIM: ${s.toFixed(4)} (1 = одинаково)`;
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
        const f = files[e.payload[0]];
        if (!f) return;
        f.status = e.payload[1];
        f.error = ''; f.out = ''; f.out_size = null; f.crf = null; f.done = '';
      }),
      listen<Done>('compress://done', e => {
        const d = e.payload, f = files[d.index];
        if (!f) return;
        f.out = d.out; f.out_size = d.out_size; f.crf = d.crf; f.status = 'готово'; f.done = runKey;
        status = `Готово: ${human(f.size)} → ${human(d.out_size)} (${delta(f)})`;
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
      <p data-tauri-drag-region>Просто работать с видео</p>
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
          <button class={tab === 'tools' ? 'on' : ''} onclick={() => tab = 'tools'}>Все инструменты</button>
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
    <Glass cls="queue {dragging ? 'drag' : ''}">
      <div class="q-head">
        <strong>Видео</strong>
        {#if files.length}<span class="count">{count(files.length)}</span>{/if}
        <span class="spacer"></span>
        {#if files.length}
          <button class="ghost" title="Ctrl+O" onclick={pick} disabled={running}>+ Добавить</button>
          <button class="ghost" onclick={clear} disabled={running}>Очистить</button>
        {/if}
      </div>
      <div class="rows">
        {#each files as f (f.path)}
          <div class="row">
            {#if f.thumb}<img class="thumb" src={f.thumb} alt="" />
            {:else}<div class="thumb thumb-ph">▣</div>{/if}
            <div class="rmeta">
              <div class="rname" title={f.path}>{baseName(f.path)}</div>
              <div class="rsub {f.status === 'готово' ? 'ok' : f.status === 'ошибка' ? 'err' : ''}">
                <span title={f.error || f.out}>{sizeText(f)} · {time(f.duration)} · {f.status}{f.error ? `: ${f.error.split('\n').pop()}` : ''}</span>
              </div>
            </div>
            {#if f.out_size != null || (!task.tool && f.status !== 'готово')}
              <div class="badge {f.out_size != null ? 'ok' : ''}">{delta(f)}</div>
            {/if}
            {#if f.status === 'готово'}
              {#if f.crf != null}
                <button class="ghost" title="Сравнить до и после" aria-label="Сравнить до и после" onclick={() => openCompare(f)}>⇆</button>
                <button class="ghost" title="Измерить сходство с оригиналом" onclick={() => checkSsim(f)}>SSIM</button>
              {/if}
              <button class="ghost" title="Показать в папке" onclick={() => invoke('reveal', { path: f.out })}>В папке</button>
            {/if}
            <button class="ghost" title="Обрезать это видео" aria-label="Обрезать это видео" disabled={running} onclick={() => trim(f)}>✂</button>
            <button class="x" title="Убрать из списка" aria-label="Убрать из списка" disabled={running} onclick={() => remove(f)}>×</button>
          </div>
        {:else}
          <button class="dz-btn queue-empty" onclick={pick}>
            <span class="dz-ico">{dragging ? '✨' : '📥'}</span>
            <span class="dz-title">{dragging ? 'Отпустите, чтобы добавить' : 'Перетащите видео сюда'}</span>
            <span class="dz-sub">или нажмите, чтобы выбрать файлы</span>
          </button>
        {/each}
      </div>
    </Glass>

    <Glass cls="tasks">
      <div class="tasks-head">
        <strong>Что сделать?</strong>
        <div class="seg">
          {#each GROUPS as [id, label]}
            <button class={group === id ? 'on' : ''} aria-pressed={group === id} onclick={() => group = id}>{label}</button>
          {/each}
        </div>
      </div>
      <div class="task-grid">
        {#each TASKS.filter(t => t.group === group) as t (t.id)}
          <button class="task {action === t.id ? 'on' : ''}" aria-pressed={action === t.id}
                  disabled={running} onclick={() => choose(t.id)}>
            <b>{t.name}</b><span>{t.note}</span>
          </button>
        {/each}
      </div>
    </Glass>

    <div class="footer">
      {#if running}<div class="progress"><i style="width:{progress * 100}%"></i></div>{/if}
      <div class="status" title={status} aria-live="polite">{status}</div>
      <div class="actions">
        <span class="picked">Выбрано: <b>{task.name}</b></span>
        <button class="ghost" onclick={() => customize(task)} disabled={running}>Настроить подробнее</button>
        <span class="spacer"></span>
        {#if running}
          <button class="btn" onclick={cancel}>Отмена</button>
        {:else}
          <button class="btn primary" onclick={start} disabled={!pending.length}>
            {!files.length ? 'Сначала добавьте видео' : pending.length ? `${task.verb} · ${count(pending.length)}` : 'Всё готово ✓'}
          </button>
        {/if}
      </div>
    </div>
  </div>
  {:else if view === 'help'}
    <Help />
  {:else if view === 'edit'}
    {#if tab === 'trim'}
      <Trim {files} {progress} bind:running bind:status oncancel={cancel} onpick={pick} />
    {:else}
      <Tools {files} {progress} bind:running bind:status oncancel={cancel} onpick={pick} />
    {/if}
  {:else}
  <div class="view view-enter">
    <div class="settings">
      <Glass cls="card">
        <h3>Свои настройки сжатия</h3>
        <div class="note">Сохраняются сами. При изменении на экране «Сжатие» выбирается карточка «Свои настройки».</div>
        <div class="line-actions">
          <button class="ghost" disabled={running} onclick={() => view = 'main'}>Перейти к сжатию</button>
          <button class="ghost" disabled={running} onclick={() => {
            cfg = { ...DEF };
            localStorage.setItem('squeeze.cfg', JSON.stringify(cfg));
          }}>Вернуть стандартные</button>
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Что важнее?</h3>
        <div class="seg">
          {#each QUALITIES as [k, l]}
            <button class={cfg.quality === k ? 'on' : ''} disabled={running} onclick={() => set('quality', k)}>{l}</button>
          {/each}
        </div>
        <div class="note">
          {cfg.quality === 'lossless' ? 'Картинка сохранится полностью, но файл может стать больше исходного.'
            : cfg.quality === 'visual' ? 'Разница обычно незаметна. Лучший выбор, если сомневаетесь.'
            : 'Файл меньше, отличия можно заметить при увеличении.'}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Максимальный размер файла</h3>
        <div class="line-actions">
          <input type="number" min="1" step="1" placeholder="без лимита" aria-label="Максимальный размер в мегабайтах"
                 disabled={running} value={cfg.target_mb ?? ''}
                 oninput={e => set('target_mb', Number(e.currentTarget.value) || null)} />
          <span class="note" style="margin:0">МБ. С лимитом сжатие идёт дольше: качество подбирается в несколько попыток.</span>
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Где будете смотреть?</h3>
        <div class="seg">
          {#each CODECS as [k, l]}
            <button class={cfg.codec === k ? 'on' : ''} disabled={running} onclick={() => set('codec', k)}>{l}</button>
          {/each}
        </div>
      </Glass>

      <Glass cls="card">
        <h3>Скорость работы</h3>
        <div class="seg">
          {#each SPEEDS as [k, l]}
            <button class={cfg.preset === k ? 'on' : ''} disabled={running} onclick={() => set('preset', k)}>{l}</button>
          {/each}
        </div>
        <div class="note">Чем дольше обработка, тем эффективнее сжатие.</div>
      </Glass>

      <Glass cls="card">
        <h3>Звук и субтитры</h3>
        <div class="note">Качество звука: {cfg.audio_kbps} кбит/с. Для большинства видео хватает 160.</div>
        <input type="range" min="96" max="320" step="16" value={cfg.audio_kbps} aria-label="Качество звука"
               disabled={running} oninput={e => set('audio_kbps', Number(e.currentTarget.value))} />
        <div class="checks">
          <label><input type="checkbox" checked={cfg.all_audio} disabled={running}
                 onchange={e => set('all_audio', e.currentTarget.checked)} /> Сохранить все аудиодорожки</label>
          <label><input type="checkbox" checked={cfg.subs} disabled={running}
                 onchange={e => set('subs', e.currentTarget.checked)} /> Сохранить субтитры</label>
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
