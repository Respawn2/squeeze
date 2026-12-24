<script module lang="ts">
  // Отметки сохраняются при переходе на другой экран
  const store = $state({ path: '', loaded: '', a: 0, b: 0, fast: false, out: '' });
  export function openTrim(path: string) { store.path = path; }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { save } from '@tauri-apps/plugin-dialog';
  import Glass from './Glass.svelte';
  import type { Media } from './tools';

  let { files, progress, running = $bindable(), status = $bindable(), onpick, oncancel }: {
    files: Media[]; progress: number; running: boolean; status: string;
    onpick: () => void; oncancel: () => void;
  } = $props();

  const MIN = 0.05;
  let video = $state<HTMLVideoElement | null>(null);
  let url = $state('');
  let failed = $state(false);
  let playing = $state(false);
  let now = $state(0);
  let dur = $state(0);
  let drag: '' | 'a' | 'b' | 'seek' = '';
  let segment = false;
  let pending: number | null = null;

  const file = $derived(files.find(f => f.path === store.path) ?? files[0]);
  const path = $derived(file?.path ?? '');
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
  const pct = (t: number) => dur ? clamp(t / dur, 0, 1) * 100 : 0;

  function fmt(t: number) {
    const ms = Math.round(t * 1000);
    const two = (n: number) => String(n).padStart(2, '0');
    const h = Math.floor(ms / 3600000);
    return `${h ? `${h}:` : ''}${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
  }
  function parse(v: string): number | null {
    const p = v.trim().replace(',', '.').split(':');
    if (p.length > 3 || !p.every(x => /^\d+(\.\d*)?$/.test(x))) return null;
    return p.reduce((sum, x) => sum * 60 + Number(x), 0);
  }

  // Новый файл сразу открывается в редакторе
  let known = untrack(() => files.length);
  $effect(() => {
    if (files.length > known) store.path = files[files.length - 1].path;
    known = files.length;
  });

  $effect(() => {
    const p = path;
    let stale = false;
    untrack(() => {
      url = ''; failed = false; playing = false; segment = false; pending = null;
      dur = file?.duration ?? 0;
      if (store.loaded !== p) {
        store.loaded = p; store.a = 0; store.b = dur; store.out = '';
      }
      now = store.a;
    });
    if (p) invoke<string>('media_url', { path: p })
      .then(u => { if (!stale) url = u; })
      .catch(e => { if (!stale) { failed = true; status = `Ошибка: ${e}`; } });
    return () => { stale = true; };
  });

  // Плавный бегунок и остановка в конце сегмента
  $effect(() => {
    if (!playing) return;
    let id = 0;
    const tick = () => {
      sync();
      if (segment && now >= store.b) { video?.pause(); seek(store.b); return; }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  });

  function sync() {
    if (video && pending == null && !video.seeking) now = video.currentTime;
  }
  function onmeta() {
    if (!video) return;
    if (!dur && Number.isFinite(video.duration)) { dur = video.duration; store.b = dur; }
    if (now) seek(now);
  }
  function seek(t: number) {
    segment = false;
    now = clamp(t, 0, dur);
    if (!video) return;
    if (video.seeking) pending = now; else video.currentTime = now;
  }
  function onseeked() {
    if (pending != null && video) { const t = pending; pending = null; video.currentTime = t; }
    else sync();
  }
  function play() { video?.play().catch(e => status = `Не удалось воспроизвести: ${e}`); }
  function toggle() {
    if (!video) return;
    if (video.paused) play(); else video.pause();
  }
  function playSegment() { seek(store.a); segment = true; play(); }

  function setA(t: number) {
    store.a = clamp(t, 0, dur - MIN);
    if (store.b < store.a + MIN) store.b = dur;
  }
  function setB(t: number) {
    store.b = clamp(t, MIN, dur);
    if (store.a > store.b - MIN) store.a = 0;
  }
  function typed(e: Event & { currentTarget: HTMLInputElement }, which: 'a' | 'b') {
    const t = parse(e.currentTarget.value);
    if (t == null) status = 'Время вводится так: 1:23.456';
    else {
      if (which === 'a') setA(t); else setB(t);
      seek(store[which]);
    }
    e.currentTarget.value = fmt(store[which]);
  }
  function moveHandle(which: 'a' | 'b', t: number) {
    store[which] = which === 'a' ? clamp(t, 0, store.b - MIN) : clamp(t, store.a + MIN, dur);
    seek(store[which]);
  }

  function dragTo(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!drag || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = clamp((e.clientX - r.left) / r.width, 0, 1) * dur;
    if (drag === 'seek') seek(t); else moveHandle(drag, t);
  }
  function down(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (e.button !== 0) return;
    const h = (e.target as HTMLElement).closest<HTMLElement>('[data-h]')?.dataset.h;
    drag = h === 'a' || h === 'b' ? h : 'seek';
    e.currentTarget.setPointerCapture(e.pointerId);
    dragTo(e);
  }
  function handleKey(e: KeyboardEvent, which: 'a' | 'b') {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    moveHandle(which, store[which] + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.04));
  }
  function onKey(e: KeyboardEvent) {
    if (!file || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest('input,select')) return;
    const step = e.shiftKey ? 1 : 0.04;
    if (e.code === 'Space') { if (!e.repeat) toggle(); }
    else if (e.code === 'KeyA') setA(now);
    else if (e.code === 'KeyB') setB(now);
    else if (e.key === 'ArrowLeft') seek(now - step);
    else if (e.key === 'ArrowRight') seek(now + step);
    else return;
    e.preventDefault();
  }

  async function exportClip() {
    if (running || !file || store.b - store.a < MIN) return;
    video?.pause();
    const src = file.path, a = store.a, length = store.b - store.a, fast = store.fast;
    const ext = fast ? (src.match(/\.([^./\\]+)$/)?.[1] ?? 'mkv') : 'mp4';
    try {
      const out = await save({
        title: 'Экспорт сегмента',
        defaultPath: `${src.replace(/\.[^./\\]+$/, '')} [фрагмент].${ext}`,
        filters: [{ name: 'Видео', extensions: [ext] }]
      });
      if (!out || running) return;
      const args = [
        '-ss', a.toFixed(3), '-t', length.toFixed(3), '-i', src, '-map', '0:v:0', '-map', '0:a?',
        ...(fast
          ? ['-c', 'copy', '-avoid_negative_ts', 'make_zero']
          : ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
             '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'])
      ];
      running = true; store.out = ''; status = 'Экспортируем сегмент…';
      store.out = await invoke<string>('export_clip', {
        job: { path: src, args, ext, tag: '', duration: length, frames: false }, out
      });
      status = `Сохранено: ${baseName(store.out)}`;
    } catch (e) { status = `Экспорт: ${e}`; }
    finally { running = false; }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="view view-enter">
  {#if !file}
    <Glass cls="trim-empty">
      <button class="dz-btn" onclick={onpick}>
        <span class="dz-ico">✂️</span>
        <span class="dz-title">Перетащите видео сюда</span>
        <span class="dz-sub">или нажмите, чтобы выбрать файл</span>
      </button>
    </Glass>
  {:else}
    <div class="line">
      <select value={path} disabled={running} aria-label="Файл" onchange={e => store.path = e.currentTarget.value}>
        {#each files as f (f.path)}<option value={f.path}>{baseName(f.path)}</option>{/each}
      </select>
      <button class="ghost" onclick={onpick} disabled={running}>Открыть…</button>
    </div>

    <div class="stage">
      {#if url && !failed}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} src={url} preload="auto" playsinline
               onloadedmetadata={onmeta} ontimeupdate={sync} {onseeked}
               onplay={() => playing = true} onpause={() => playing = false}
               onerror={() => failed = true}></video>
        <button class="tap" tabindex="-1" aria-label="Пуск или пауза" onclick={toggle}></button>
      {:else if failed}
        <p>Плеер не смог открыть видео. Возможно, не хватает кодеков GStreamer: gst-libav и gst-plugins-good.<br>
          Время А и Б можно ввести вручную, экспорт всё равно доступен.</p>
      {/if}
    </div>

    <Glass cls="trim-panel">
      <div class="track" role="presentation" onpointerdown={down} onpointermove={dragTo}
           onpointerup={() => drag = ''} onpointercancel={() => drag = ''}>
        <div class="seg-fill" style="left:{pct(store.a)}%;width:{pct(store.b) - pct(store.a)}%"></div>
        <div class="playhead" style="left:{pct(now)}%"></div>
        <div class="handle" data-h="a" role="slider" tabindex="0" aria-label="Точка А"
             aria-valuemin={0} aria-valuemax={dur} aria-valuenow={store.a} aria-valuetext={fmt(store.a)}
             style="left:{pct(store.a)}%" onkeydown={e => handleKey(e, 'a')}>А</div>
        <div class="handle" data-h="b" role="slider" tabindex="0" aria-label="Точка Б"
             aria-valuemin={0} aria-valuemax={dur} aria-valuenow={store.b} aria-valuetext={fmt(store.b)}
             style="left:{pct(store.b)}%" onkeydown={e => handleKey(e, 'b')}>Б</div>
      </div>

      <div class="points">
        <div class="point">
          <b>А</b>
          <input type="text" aria-label="Время точки А" value={fmt(store.a)} onchange={e => typed(e, 'a')} />
          <button class="ghost" title="Поставить А на текущий кадр (A)" onclick={() => setA(now)}>Отметить</button>
        </div>
        <div class="play">
          <button class="icon-btn" aria-label={playing ? 'Пауза' : 'Пуск'} title="Пробел" onclick={toggle}>{playing ? '⏸' : '▶'}</button>
          <span>{fmt(now)} / {fmt(dur)}</span>
        </div>
        <div class="point">
          <b>Б</b>
          <input type="text" aria-label="Время точки Б" value={fmt(store.b)} onchange={e => typed(e, 'b')} />
          <button class="ghost" title="Поставить Б на текущий кадр (B)" onclick={() => setB(now)}>Отметить</button>
        </div>
      </div>

      <div class="line">
        <button class="ghost" onclick={playSegment}>▶ Сегмент</button>
        <span class="len">Длина: {fmt(store.b - store.a)}</span>
        <span class="spacer"></span>
        <label class="fast" title="Без перекодирования. Начало сдвигается к ключевому кадру">
          <input type="checkbox" bind:checked={store.fast} disabled={running} /> Быстро, но менее точно
        </label>
      </div>
    </Glass>
  {/if}

  <div class="footer">
    {#if running}<div class="progress"><i style="width:{progress * 100}%"></i></div>{/if}
    <div class="status" title={status}>{status}</div>
    <div class="actions">
      <button class="btn" onclick={oncancel} disabled={!running}>Отмена</button>
      <span class="spacer"></span>
      {#if store.out}
        <button class="btn" style="margin-right:10px" onclick={() => invoke('reveal', { path: store.out })}>Показать в папке</button>
      {/if}
      <button class="btn primary" onclick={exportClip} disabled={running || !file || store.b - store.a < MIN}>
        {running ? 'Работаем…' : 'Экспорт…'}
      </button>
    </div>
  </div>
</div>

<style>
  :global(.trim-empty){flex:1;min-height:0}
  :global(.trim-panel){flex:0 0 auto;padding:18px 22px 14px}
  .line{display:flex;align-items:center;gap:12px;flex:0 0 auto}
  select,input[type="text"]{
    height:32px;padding:0 10px;border-radius:10px;font-family:inherit;font-size:12px;color:var(--fg);outline:none;
    background:var(--well);border:1px solid var(--border);box-shadow:inset 0 2px 5px var(--edge-lo);
  }
  select{flex:1;min-width:0;-webkit-appearance:none;appearance:none;cursor:pointer}
  option{color:var(--fg);background:var(--bg)}
  input[type="text"]{width:98px;text-align:center;font-variant-numeric:tabular-nums;-webkit-user-select:text;user-select:text}
  select:focus,input[type="text"]:focus{border-color:var(--accent)}
  .stage{
    position:relative;flex:1;min-height:0;display:grid;place-items:center;overflow:hidden;border-radius:18px;
    background:#0b0a0a;border:1px solid var(--border);box-shadow:var(--drop);
  }
  .stage video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
  .stage p{padding:24px;text-align:center;color:#c9c1b7;font-size:12px}
  .tap{position:absolute;inset:0;width:100%;height:100%;border:0;background:none;cursor:pointer}
  .track{
    position:relative;height:40px;margin:0 12px;border-radius:10px;cursor:pointer;touch-action:none;
    background:var(--well);box-shadow:inset 0 2px 6px var(--edge-lo);
  }
  .seg-fill{
    position:absolute;top:0;bottom:0;pointer-events:none;
    background:rgba(233,178,119,.35);border-block:2px solid var(--accent);
  }
  .playhead{position:absolute;top:-5px;bottom:-5px;width:2px;margin-left:-1px;background:var(--fg);pointer-events:none}
  .handle{
    position:absolute;top:-3px;bottom:-3px;width:22px;margin-left:-11px;border-radius:7px;cursor:ew-resize;
    display:grid;place-items:center;font-size:12px;font-weight:700;color:#211e1b;
    background:linear-gradient(170deg,#ffe0b8,#e9b277);box-shadow:inset 0 1px 0 #fff,0 4px 10px rgba(0,0,0,.35);
  }
  .handle:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
  .points{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin:16px 0 12px}
  .point,.play{display:flex;align-items:center;gap:8px}
  .play span,.len{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
  .fast{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--muted);cursor:pointer}
  .fast input{accent-color:var(--accent)}
</style>