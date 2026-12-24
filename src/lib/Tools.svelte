<script module lang="ts">
  import { defaults, type Opts } from './tools';
  type Result = { name: string; out: string | null; error: string | null };
  // Живёт на уровне модуля: настройки не теряются при смене экрана
  const store = $state({ o: defaults(), results: [] as Result[] });
  export function usePreset(patch: Opts) { store.o = { ...defaults(), ...patch }; }
</script>

<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { open } from '@tauri-apps/plugin-dialog';
  import Glass from './Glass.svelte';
  import { SECTIONS, build, merge, type Field, type Job, type Media } from './tools';

  let { files, progress, running = $bindable(), status = $bindable(), oncancel, onpick }: {
    files: Media[]; progress: number; running: boolean; status: string;
    oncancel: () => void; onpick: () => void;
  } = $props();

  const KINDS = ['filters', 'encoders', 'decoders', 'muxers', 'demuxers', 'bsfs', 'pix_fmts', 'protocols', 'hwaccels'];
  const initial = defaults();
  const changed = (fields: Field[]) => fields.filter(f => store.o[f.k] !== initial[f.k]).length;
  let kind = $state('filters');
  let query = $state('');
  let info = $state('');
  const shown = $derived(
    info.split('\n').filter(l => l.toLowerCase().includes(query.trim().toLowerCase())).join('\n')
  );

  const command = $derived.by(() => {
    try {
      const job = build(files[0] ?? { path: 'видео.mp4', duration: 60, has_audio: true }, store.o);
      return 'ffmpeg ' + [...job.args, `результат.${job.ext}`]
        .map(a => /^[\w./:=+-]+$/.test(a) ? a : `'${a.replaceAll("'", `'\\''`)}'`).join(' ');
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  });

  async function choose(f: Field) {
    const p = await open({ multiple: false, filters: [{ name: f.label, extensions: f.ext ?? [] }] });
    if (typeof p === 'string') store.o[f.k] = p;
  }

  async function run(mode: 'all' | 'test' | 'merge') {
    if (running || !files.length) return;
    let jobs: Job[];
    try {
      jobs = mode === 'merge' ? [merge(files, store.o)]
        : mode === 'test' ? [build(files[0], store.o, true)]
        : files.map(f => build(f, store.o));
    } catch (e) { status = e instanceof Error ? e.message : String(e); return; }
    running = true; store.results = []; status = 'Запускаем…';
    try {
      store.results = await invoke<Result[]>('run_tool', { jobs });
      const ok = store.results.filter(r => r.out).length;
      status = `Готово: ${ok} из ${jobs.length}`;
    } catch (e) { status = `Ошибка: ${e}`; }
    finally { running = false; }
  }

  async function lookup(name = '') {
    info = 'Загружаем…';
    try { info = await invoke<string>('ffmpeg_info', { kind, name }); }
    catch (e) { info = String(e); }
  }
</script>

<div class="view view-enter">
  <div class="q-head" style="margin:0 4px">
    <strong>Все инструменты</strong>
    <span class="count">{files.length} файл(ов) в очереди</span>
    <span class="spacer"></span>
    <button class="ghost" onclick={onpick} disabled={running}>Добавить файлы</button>
    <button class="ghost" onclick={() => store.o = defaults()} disabled={running}>Сбросить</button>
    
  </div>

  <div class="settings">
    {#each SECTIONS as sec, i}
      <Glass cls="card">
        <details class="fold" open={i === 0}>
        <summary>{sec.title} <span class="hint-title">{sec.hint}</span>
          {#if changed(sec.fields)}<span class="changed">изменено: {changed(sec.fields)}</span>{/if}
        </summary>
        <div class="grid">
          {#each sec.fields as f (f.k)}
            {#if f.type === 'check'}
              <label class="check"><input type="checkbox" bind:checked={store.o[f.k]} /> {f.label}</label>
            {:else if f.type === 'file'}
              <div class="field">
                <span>{f.label}</span>
                <div class="file">
                  <button class="ghost" title={store.o[f.k]} onclick={() => choose(f)}>
                    {store.o[f.k] ? store.o[f.k].split(/[\\/]/).pop() : 'Выбрать…'}
                  </button>
                  {#if store.o[f.k]}<button class="x" aria-label="Убрать файл" onclick={() => store.o[f.k] = ''}>×</button>{/if}
                </div>
              </div>
            {:else}
              <label class="field">
                <span>{f.label}</span>
                {#if f.type === 'select'}
                  <select bind:value={store.o[f.k]}>
                    {#each f.opts ?? [] as [v, l]}<option value={v}>{l}</option>{/each}
                  </select>
                {:else}
                  <input type="text" placeholder={f.ph} bind:value={store.o[f.k]} />
                {/if}
              </label>
            {/if}
          {/each}
        </div>
        </details>
      </Glass>
    {/each}

    <Glass cls="card">
      <h3>Склейка <span class="hint-title">вся очередь по порядку, эффекты не применяются</span></h3>
      <div class="line">
        <select bind:value={store.o.mergeSize} aria-label="Размер склейки">
          {#each ['1920x1080', '1080x1920', '1080x1080', '1280x720', '3840x2160'] as v}<option value={v}>{v}</option>{/each}
        </select>
        <button class="ghost" onclick={() => run('merge')} disabled={running || files.length < 2}>Склеить</button>
      </div>
    </Glass>

    <Glass cls="card">
      <details class="fold">
        <summary>Команда ffmpeg <span class="hint-title">для первого файла</span></summary>
        <pre>{command}</pre>
      </details>
    </Glass>

    <Glass cls="card">
      <details class="fold">
        <summary>Справочник ffmpeg <span class="hint-title">для опытных</span></summary>
      <div class="line">
        <select bind:value={kind} aria-label="Раздел">
          {#each KINDS as k}<option value={k}>{k}</option>{/each}
        </select>
        <input type="text" placeholder="поиск или точное имя" bind:value={query} />
        <button class="ghost" onclick={() => lookup()}>Список</button>
        <button class="ghost" disabled={!query.trim()}
                onclick={() => { const n = query.trim(); query = ''; lookup(n); }}>Параметры</button>
      </div>
      {#if info}<pre>{shown || 'Ничего не найдено'}</pre>{/if}
      </details>
    </Glass>

    {#if store.results.length}
      <Glass cls="card">
        <h3>Результаты</h3>
        {#each store.results as r}
          <div class="result">
            <span class={r.out ? 'ok' : 'err'}>{r.out ? r.out.split(/[\\/]/).pop() : `${r.name}: ${r.error}`}</span>
            {#if r.out}<button class="ghost" title="Показать в папке" onclick={() => invoke('reveal', { path: r.out })}>↗</button>{/if}
          </div>
        {/each}
      </Glass>
    {/if}
  </div>

  <div class="footer">
    <div class="progress"><i style="width:{progress * 100}%"></i></div>
    <div class="status" title={status}>{status}</div>
    <div class="actions">
      <button class="btn" onclick={oncancel} disabled={!running}>Отмена</button>
      <span class="spacer"></span>
      <button class="btn" style="margin-right:10px" onclick={() => run('test')} disabled={running || !files.length}>Проба 10 сек</button>
      <button class="btn primary" onclick={() => run('all')} disabled={running || !files.length}>
        {running ? 'Работаем…' : 'Обработать всё'}
      </button>
    </div>
  </div>
</div>

<style>
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px 14px;margin-top:12px;align-items:end}
  .field{display:flex;flex-direction:column;gap:5px;min-width:0;font-size:11px;color:var(--muted)}
  .check{display:flex;align-items:center;gap:7px;min-height:34px;font-size:11px;cursor:pointer}
  .check input{accent-color:var(--accent)}
  input[type="text"],select{
    width:100%;height:34px;padding:0 10px;border-radius:10px;font:12px inherit;font-family:inherit;color:var(--fg);
    background:var(--well);border:1px solid var(--border);box-shadow:inset 0 2px 5px var(--edge-lo);outline:none;
    -webkit-user-select:text;user-select:text;
  }
  select{-webkit-appearance:none;appearance:none;cursor:pointer}
  option{color:var(--fg);background:var(--bg)}
  input[type="text"]:focus,select:focus{border-color:var(--accent)}
  .file{display:flex;align-items:center;height:34px}
  .file .ghost{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .line{display:flex;align-items:center;gap:10px;margin-top:12px}
  .line select{width:150px;flex:0 0 auto}
  pre{
    margin-top:12px;padding:12px;max-height:260px;overflow:auto;border-radius:12px;background:var(--well);
    font:11px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;
    -webkit-user-select:text;user-select:text;
  }
  .result{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;font-size:12px}
  .result span{white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
  .ok{color:var(--ok)}
  .err{color:var(--danger)}
</style>