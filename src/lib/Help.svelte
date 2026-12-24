<script lang="ts">
  import Glass from './Glass.svelte';

  const KEYS = [
    ['Ctrl+O', 'добавить видео'], ['Ctrl+,', 'настройки'],
    ['Пробел', 'начать или отменить; в обрезке пуск и пауза'],
    ['A / B', 'поставить точку А или Б'],
    ['← / →', 'сдвиг на 0,04 с, с Shift на 1 с'], ['Esc', 'закрыть сравнение или настройки']
  ];
</script>

<div class="view view-enter">
  <div class="settings">
    <Glass cls="card">
      <h3>Три шага</h3>
      <ol>
        <li>Перетащите видео в окно.</li>
        <li>Выберите карточку в блоке «Что сделать?».</li>
        <li>Нажмите главную кнопку. Новый файл появится рядом с исходным, исходный не изменится.</li>
      </ol>
    </Glass>

    <Glass cls="card">
      <h3>Что выбрать</h3>
      <ul>
        <li><b>Не знаете, с чего начать:</b> «Почти без потерь».</li>
        <li><b>Файл не отправляется:</b> «До 50 МБ».</li>
        <li><b>Видео не открывается на телефоне:</b> «Для любых устройств».</li>
        <li><b>Нужна только музыка или речь:</b> «Сменить формат» → «Только звук».</li>
        <li><b>Плохо слышно голос:</b> «Улучшить» → «Чистый голос».</li>
      </ul>
      <p>Нужно изменить детали? Выберите карточку и нажмите «Настроить подробнее».</p>
    </Glass>

    <Glass cls="card">
      <h3>Как вырезать фрагмент</h3>
      <ol>
        <li>Нажмите ✂ рядом с видео.</li>
        <li>Включите его и нажмите «Отметить» у точек А и Б. Время можно вписать вручную: <code>1:23.456</code>.</li>
        <li>Проверьте кнопкой «▶ Сегмент» и нажмите «Экспорт…».</li>
      </ol>
    </Glass>

    <Glass cls="card">
      <h3>Как проверить качество</h3>
      <p>После сжатия нажмите ⇆ и двигайте ползунок между старым и новым видео. SSIM показывает сходство числом: чем ближе к 1, тем меньше отличий.</p>
    </Glass>

    <Glass cls="card">
      <h3>Горячие клавиши</h3>
      <dl>{#each KEYS as [k, v]}<dt><kbd>{k}</kbd></dt><dd>{v}</dd>{/each}</dl>
    </Glass>

    <Glass cls="card">
      <h3>Если что-то не работает</h3>
      <ul>
        <li><b>Файлы не добавляются:</b> проверьте, что установлены ffmpeg и ffprobe.</li>
        <li><b>Видео не играет в обрезке:</b> установите кодеки GStreamer (libav и good).</li>
        <li><b>«Быстро в MP4» выдаёт ошибку:</b> выберите «Для любых устройств».</li>
      </ul>
    </Glass>

    <Glass cls="card">
      <details class="fold">
        <summary>Для опытных: свои параметры ffmpeg</summary>
        <p>Поля находятся в «Редактирование» → «Все инструменты» → «Любые параметры ffmpeg».</p>
        <ul>
          <li><b>Видеофильтры:</b> <code>negate</code> инвертирует цвета.</li>
          <li><b>Аудиофильтры:</b> <code>bass=g=6</code> усиливает бас.</li>
          <li><b>Перед входным файлом:</b> <code>-hwaccel auto</code> включает аппаратное декодирование.</li>
          <li><b>Перед выходным файлом:</b> <code>-tune film</code> настраивает H.264 под кино.</li>
        </ul>
      </details>
    </Glass>
  </div>
</div>

<style>
  ol,ul{margin:10px 0 0 18px;font-size:12px;line-height:1.7;color:var(--muted)}
  li b{color:var(--fg)}
  p{margin-top:10px;font-size:12px;color:var(--muted)}
  code,kbd{padding:1px 6px;border-radius:6px;font:11px ui-monospace,monospace;color:var(--fg);background:var(--well);-webkit-user-select:text;user-select:text}
  dl{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;margin-top:12px;font-size:12px;color:var(--muted)}
</style>
