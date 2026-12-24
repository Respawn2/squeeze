export type Media = { path: string; duration: number; has_audio: boolean };
export type Opts = Record<string, any>;
export type Job = {
  path: string; args: string[]; ext: string; tag: string; duration: number; frames: boolean;
};
export type Field = {
  k: string; label: string; type?: 'text' | 'select' | 'check' | 'file';
  ph?: string; opts?: [string, string][]; ext?: string[];
};

const s = (k: string, label: string, opts: [string, string][]): Field => ({ k, label, type: 'select', opts });
const t = (k: string, label: string, ph = ''): Field => ({ k, label, type: 'text', ph });
const c = (k: string, label: string): Field => ({ k, label, type: 'check' });
const same = (...v: string[]) => v.map(x => [x, x] as [string, string]);

export const SECTIONS: { title: string; hint: string; fields: Field[] }[] = [
  { title: 'Конвертация', hint: 'формат и видеокодек', fields: [
    s('format', 'Формат', [
      ...same('mp4', 'mkv', 'mov', 'webm', 'avi', 'ts'),
      ['gif', 'GIF'], ['webp', 'WebP-анимация'],
      ...same('mp3', 'm4a', 'opus', 'flac', 'wav', 'ac3'),
      ['png', 'Все кадры PNG'], ['jpg', 'Скриншот JPG']
    ]),
    s('vcodec', 'Видеокодек', [
      ['auto', 'Авто'], ['copy', 'Без перекодирования'],
      ['libx264', 'H.264'], ['libx265', 'H.265'], ['libsvtav1', 'AV1'], ['libvpx-vp9', 'VP9'],
      ['prores_ks', 'ProRes HQ'], ['dnxhd', 'DNxHR HQ'], ['ffv1', 'FFV1 без потерь'], ['mpeg4', 'MPEG-4'],
      ['h264_nvenc', 'H.264 NVIDIA'], ['hevc_nvenc', 'H.265 NVIDIA'], ['av1_nvenc', 'AV1 NVIDIA'],
      ['h264_vaapi', 'H.264 VAAPI'], ['hevc_vaapi', 'H.265 VAAPI'], ['av1_vaapi', 'AV1 VAAPI']
    ]),
    t('crf', 'Качество CRF/CQ', 'авто, меньше = лучше'),
    t('vbit', 'Видеобитрейт, кбит/с', 'вместо CRF'),
    s('preset', 'Пресет x264/x265', same('ultrafast', 'veryfast', 'fast', 'medium', 'slow', 'veryslow')),
    s('pix', 'Формат пикселей', [['', 'Авто'], ...same('yuv420p', 'yuv420p10le', 'yuv422p', 'yuv444p')])
  ] },
  { title: 'Обрезка и геометрия', hint: 'время: 90 или 1:30.5', fields: [
    t('start', 'Начало', '0:00'), t('end', 'Конец', 'до конца'),
    s('size', 'Короткая сторона', [['', 'Исходная'], ...same('2160', '1440', '1080', '720', '480', '360')]),
    s('aspect', 'Кадрировать по центру', [['', 'Нет'], ...same('16/9', '9/16', '1/1', '4/5', '4/3', '21/9')]),
    t('crop', 'Точный кроп', 'ширина:высота:x:y'),
    s('rotate', 'Поворот', [['', 'Нет'], ['transpose=1', '90° вправо'], ['transpose=2', '90° влево'], ['hflip,vflip', '180°']]),
    c('hflip', 'Отразить по горизонтали'), c('vflip', 'Отразить по вертикали')
  ] },
  { title: 'Время и движение', hint: '', fields: [
    t('speed', 'Скорость', '1 (0.5 медленнее, 2 быстрее)'), t('fps', 'Кадров/с', 'исходная'),
    t('fadeIn', 'Появление, сек', '0'), t('fadeOut', 'Затухание, сек', '0'),
    c('smooth', 'Плавность: дорисовать кадры'), c('reverse', 'Задом наперёд'), c('stab', 'Стабилизация')
  ] },
  { title: 'Картинка', hint: 'пустое поле = без изменений', fields: [
    t('brightness', 'Яркость', '0 (от -1 до 1)'), t('contrast', 'Контраст', '1'),
    t('saturation', 'Насыщенность', '1'), t('gamma', 'Гамма', '1'),
    s('denoise', 'Шумоподавление', [['', 'Нет'], ['hqdn3d', 'Лёгкое'], ['hqdn3d=8:6:12:9', 'Сильное'], ['nlmeans', 'Качественное, медленное']]),
    s('sharp', 'Резкость', [['', 'Нет'], ['unsharp=5:5:0.6', 'Лёгкая'], ['unsharp=5:5:1.4', 'Сильная']]),
    t('blur', 'Размытие', '0'),
    c('deint', 'Убрать чересстрочность'), c('hdr', 'HDR → SDR'), c('gray', 'Чёрно-белое'),
    c('vignette', 'Виньетка'), c('grain', 'Плёночное зерно')
  ] },
  { title: 'Звук', hint: '', fields: [
    s('acodec', 'Аудиокодек', [
      ['auto', 'Авто'], ['copy', 'Без перекодирования'], ['none', 'Убрать звук'],
      ['aac', 'AAC'], ['libmp3lame', 'MP3'], ['libopus', 'Opus'], ['flac', 'FLAC'], ['ac3', 'AC-3']
    ]),
    t('abit', 'Битрейт, кбит/с', '192'), t('volume', 'Громкость', '1 (2 = вдвое)'),
    s('rate', 'Частота, Гц', [['', 'Исходная'], ...same('48000', '44100', '22050', '16000')]),
    s('channels', 'Каналы', [['', 'Исходные'], ['1', 'Моно'], ['2', 'Стерео']]),
    { k: 'audioFile', label: 'Заменить дорожку', type: 'file', ext: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus'] },
    c('loud', 'Выровнять громкость'), c('aclean', 'Убрать шум'), c('allAudio', 'Все аудиодорожки')
  ] },
  { title: 'Наложение и метаданные', hint: '', fields: [
    t('text', 'Текст', 'водяной знак'), t('textSize', 'Размер текста', '36'),
    { k: 'logo', label: 'Логотип', type: 'file', ext: ['png', 'jpg', 'jpeg', 'webp'] },
    t('logoWidth', 'Ширина логотипа, px', '160'),
    s('place', 'Положение', [['br', 'Справа снизу'], ['bl', 'Слева снизу'], ['tr', 'Справа сверху'], ['tl', 'Слева сверху'], ['cc', 'По центру']]),
    { k: 'subFile', label: 'Вшить субтитры', type: 'file', ext: ['srt', 'ass', 'ssa', 'vtt'] },
    c('keepSubs', 'Сохранить дорожки субтитров'), c('strip', 'Удалить метаданные и главы')
  ] },
  { title: 'Любые параметры ffmpeg', hint: 'для всего, чего нет выше', fields: [
    t('rawIn', 'Перед входным файлом', '-hwaccel auto'),
    t('rawVf', 'Видеофильтры', 'negate,edgedetect'),
    t('rawAf', 'Аудиофильтры', 'bass=g=6'),
    t('rawOut', 'Перед выходным файлом', '-tune film -g 60')
  ] }
];

export function defaults(): Opts {
  const o: Opts = { mergeSize: '1920x1080' };
  for (const sec of SECTIONS) for (const f of sec.fields)
    o[f.k] = f.type === 'check' ? false : f.type === 'select' ? f.opts![0][0] : '';
  o.preset = 'medium';
  return o;
}

const AUDIO = ['mp3', 'm4a', 'opus', 'flac', 'wav', 'ac3'];
const IMAGE = ['gif', 'webp', 'png', 'jpg'];

function num(v: string, label: string, min = -Infinity, max = Infinity): number | null {
  if (!String(v).trim()) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Проверь поле «${label}»`);
  return n;
}
function seconds(v: string, label: string): number | null {
  if (!v.trim()) return null;
  return v.split(':').reduce((sum, x) => sum * 60 + (num(x, label, 0) ?? 0), 0);
}
const words = (v: string) =>
  (v.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(x => x.replace(/"([^"]*)"|'([^']*)'/g, '$1$2'));
// Два уровня экранирования: значение опции и граф фильтров
const esc = (v: string) =>
  v.replace(/[\\':]/g, '\\$&').replace(/[\\'\[\],;]/g, '\\$&');

function videoCodec(o: Opts): string {
  if (o.vcodec !== 'auto') return o.vcodec;
  return o.format === 'webm' ? 'libvpx-vp9' : o.format === 'avi' ? 'mpeg4' : 'libx264';
}
function videoArgs(o: Opts): string[] {
  const v = videoCodec(o);
  const a = ['-c:v', v];
  if (v === 'copy') return a;
  const crf = num(o.crf, 'Качество', 0, 63);
  const bit = num(o.vbit, 'Видеобитрейт', 1);
  const q = (flag: string, def: number) =>
    bit ? ['-b:v', `${bit}k`] : [flag, String(crf ?? def)];
  let pix = 'yuv420p';
  if (v === 'libx264' || v === 'libx265') a.push('-preset', o.preset, ...q('-crf', v === 'libx264' ? 20 : 23));
  else if (v === 'libsvtav1') a.push('-preset', '6', ...q('-crf', 30));
  else if (v === 'libvpx-vp9') a.push('-row-mt', '1', '-cpu-used', '2', ...q('-crf', 30), ...(bit ? [] : ['-b:v', '0']));
  else if (v.endsWith('_nvenc')) a.push('-preset', 'p5', ...q('-cq', 23), ...(bit ? [] : ['-b:v', '0']));
  else if (v.endsWith('_vaapi')) { a.push(...q('-qp', 23)); pix = ''; }
  else if (v === 'prores_ks') { a.push('-profile:v', '3'); pix = 'yuv422p10le'; }
  else if (v === 'dnxhd') { a.push('-profile:v', 'dnxhr_hq'); pix = 'yuv422p'; }
  else if (v === 'ffv1') { a.push('-level', '3'); pix = ''; }
  else if (v === 'mpeg4') a.push(...q('-q:v', 3));
  if (!v.endsWith('_vaapi') && (o.pix || pix)) a.push('-pix_fmt', o.pix || pix);
  if (['libx265', 'hevc_nvenc', 'hevc_vaapi'].includes(v) && ['mp4', 'mov'].includes(o.format)) a.push('-tag:v', 'hvc1');
  return a;
}
function audioArgs(o: Opts): string[] {
  const forced: Record<string, string> = {
    mp3: 'libmp3lame', m4a: 'aac', opus: 'libopus', flac: 'flac', wav: 'pcm_s16le', ac3: 'ac3'
  };
  let codec = o.acodec;
  if (codec !== 'copy') {
    if (forced[o.format]) codec = forced[o.format];
    else if (codec === 'auto') codec = o.format === 'webm' ? 'libopus' : o.format === 'avi' ? 'libmp3lame' : 'aac';
  }
  const a = ['-c:a', codec];
  if (codec === 'copy') return a;
  if (!['flac', 'pcm_s16le'].includes(codec)) a.push('-b:a', `${num(o.abit, 'Битрейт', 1) ?? 192}k`);
  if (o.rate || o.loud) a.push('-ar', o.rate || '48000');
  if (o.channels) a.push('-ac', o.channels);
  return a;
}
const hwIn = (o: Opts) =>
  videoCodec(o).endsWith('_vaapi') && ![...AUDIO, ...IMAGE].includes(o.format)
    ? ['-vaapi_device', '/dev/dri/renderD128'] : [];
const fast = (o: Opts) => ['mp4', 'mov', 'm4a'].includes(o.format) ? ['-movflags', '+faststart'] : [];

export function build(m: Media, o: Opts, test = false): Job {
  const audioOnly = AUDIO.includes(o.format);
  const image = IMAGE.includes(o.format);
  const start = seconds(o.start, 'Начало') ?? 0;
  const end = seconds(o.end, 'Конец') ?? m.duration;
  if (end > 0 && end <= start) throw new Error('Конец должен быть позже начала');
  let length = end > 0 ? end - start : 0;
  if (test) length = Math.min(length || 10, 10);
  const speed = num(o.speed, 'Скорость', 0.1, 20) ?? 1;
  const duration = length / speed;
  const fadeIn = num(o.fadeIn, 'Появление', 0) ?? 0;
  const fadeOut = num(o.fadeOut, 'Затухание', 0) ?? 0;
  if (fadeOut && !duration) throw new Error('Для затухания нужна известная длительность');
  const fadeAt = Math.max(0, duration - fadeOut);

  const args = [...hwIn(o), ...words(o.rawIn)];
  if (start) args.push('-ss', String(start));
  if (length && (o.end || test)) args.push('-t', String(length));
  args.push('-i', m.path);
  let inputs = 1, audioInput = 0, logoInput = 0;
  if (o.audioFile && !image) { args.push('-i', o.audioFile); audioInput = inputs++; }
  if (o.logo && !audioOnly) { args.push('-i', o.logo); logoInput = inputs++; }

  // Звук
  const af: string[] = [];
  const volume = num(o.volume, 'Громкость', 0, 100);
  if (o.aclean) af.push('afftdn');
  if (o.reverse && !audioInput) af.push('areverse');
  if (speed !== 1 && !audioInput) {
    let r = speed;
    while (r > 2) { af.push('atempo=2'); r /= 2; }
    while (r < 0.5) { af.push('atempo=0.5'); r /= 0.5; }
    af.push(`atempo=${r}`);
  }
  if (volume != null) af.push(`volume=${volume}`);
  if (o.loud) af.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (fadeIn) af.push(`afade=t=in:d=${fadeIn}`);
  if (fadeOut) af.push(`afade=t=out:st=${fadeAt}:d=${fadeOut}`);
  if (o.rawAf.trim()) af.push(o.rawAf.trim());

  // Видео
  if (!audioOnly) {
    const vf: string[] = [];
    if (o.deint) vf.push('bwdif');
    if (o.crop.trim()) vf.push(`crop=${o.crop.trim()}`);
    if (o.aspect) vf.push(`crop='min(iw,ih*${o.aspect})':'min(ih,iw/(${o.aspect}))'`);
    if (o.rotate) vf.push(o.rotate);
    if (o.hflip) vf.push('hflip');
    if (o.vflip) vf.push('vflip');
    if (o.stab) vf.push('deshake');
    if (o.hdr) vf.push('zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p');
    if (o.denoise) vf.push(o.denoise);
    const size = o.size || (o.format === 'gif' ? '480' : '');
    if (size) vf.push(`scale='if(gt(iw,ih),-2,${size})':'if(gt(iw,ih),${size},-2)':flags=lanczos`);
    if (o.sharp) vf.push(o.sharp);
    const blur = num(o.blur, 'Размытие', 0, 100);
    if (blur) vf.push(`gblur=sigma=${blur}`);
    const eq = ([['brightness', 'Яркость', -1, 1], ['contrast', 'Контраст', -10, 10],
      ['saturation', 'Насыщенность', 0, 3], ['gamma', 'Гамма', 0.1, 10]] as const)
      .map(([k, l, a, b]) => [k, num(o[k], l, a, b)] as const)
      .filter(x => x[1] != null).map(([k, v]) => `${k}=${v}`);
    if (eq.length) vf.push(`eq=${eq.join(':')}`);
    if (o.gray) vf.push('hue=s=0');
    if (o.vignette) vf.push('vignette');
    if (o.grain) vf.push('noise=alls=10:allf=t');
    if (o.subFile) vf.push(`setpts=PTS+${start}/TB,subtitles=filename=${esc(o.subFile)},setpts=PTS-${start}/TB`);
    if (o.reverse) vf.push('reverse');
    if (speed !== 1) vf.push(`setpts=PTS/${speed}`);
    const fps = num(o.fps, 'Кадров/с', 0.01, 1000) ?? (o.format === 'gif' ? 12 : null);
    if (o.smooth) vf.push(`minterpolate=fps=${fps ?? 60}`);
    else if (fps) vf.push(`fps=${fps}`);
    const pos = (w: string, h: string, tw: string, th: string) => [
      o.place === 'cc' ? `(${w}-${tw})/2` : o.place[1] === 'l' ? '24' : `${w}-${tw}-24`,
      o.place === 'cc' ? `(${h}-${th})/2` : o.place[0] === 't' ? '24' : `${h}-${th}-24`
    ];
    if (o.text.trim()) {
      const [x, y] = pos('w', 'h', 'text_w', 'text_h');
      vf.push(`drawtext=expansion=none:text=${esc(o.text)}:fontsize=${num(o.textSize, 'Размер текста', 1) ?? 36}:fontcolor=white:borderw=2:bordercolor=black@0.6:x=${x}:y=${y}`);
    }
    if (fadeIn) vf.push(`fade=t=in:d=${fadeIn}`);
    if (fadeOut) vf.push(`fade=t=out:st=${fadeAt}:d=${fadeOut}`);
    if (o.rawVf.trim()) vf.push(o.rawVf.trim());

    const copy = !image && videoCodec(o) === 'copy';
    if (copy && (vf.length || logoInput))
      throw new Error('Видеофильтры не работают без перекодирования: выбери видеокодек');

    const tail: string[] = [];
    if (o.format === 'gif') tail.push('split[pa][pb];[pa]palettegen[pal];[pb][pal]paletteuse');
    else if (!image && !copy) {
      tail.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
      if (videoCodec(o).endsWith('_vaapi')) tail.push('format=nv12,hwupload');
    }
    if (logoInput) {
      const [x, y] = pos('W', 'H', 'w', 'h');
      const width = num(o.logoWidth, 'Ширина логотипа', 1) ?? 160;
      const graph = `[0:v:0]${vf.join(',') || 'null'}[base];[${logoInput}:v:0]scale=${width}:-1[logo];`
        + `[base][logo]${[`overlay=${x}:${y}`, ...tail].join(',')}[v]`;
      args.push('-filter_complex', graph, '-map', '[v]');
    } else {
      args.push('-map', '0:v:0');
      const all = [...vf, ...tail];
      if (all.length) args.push('-vf', all.join(','));
    }
  }

  if (image) {
    args.push('-an');
    if (o.format === 'gif') args.push('-loop', '0');
    if (o.format === 'webp') args.push('-c:v', 'libwebp_anim', '-loop', '0', '-q:v', '75');
    if (o.format === 'jpg') args.push('-frames:v', '1', '-update', '1', '-q:v', '2');
  } else {
    if (audioOnly) args.push('-vn');
    else args.push(...videoArgs(o));
    if (o.acodec === 'none' && !audioOnly) args.push('-an');
    else {
      if (audioOnly && !audioInput && !m.has_audio) throw new Error('В файле нет звука');
      args.push('-map', audioInput ? `${audioInput}:a:0` : audioOnly ? '0:a:0' : o.allAudio ? '0:a?' : '0:a:0?');
      if (audioInput || m.has_audio) {
        if (o.acodec === 'copy' && af.length)
          throw new Error('Аудиофильтры и скорость не работают без перекодирования: выбери аудиокодек');
        if (af.length) args.push('-af', af.join(','));
        args.push(...audioArgs(o));
      }
    }
    if (o.keepSubs && !audioOnly)
      args.push('-map', '0:s?', '-c:s', o.format === 'webm' ? 'webvtt' : ['mp4', 'mov'].includes(o.format) ? 'mov_text' : 'copy');
    if (audioInput && duration) args.push('-t', String(duration));
    args.push(...fast(o));
  }
  if (o.strip) args.push('-map_metadata', '-1', '-map_chapters', '-1');
  args.push(...words(o.rawOut));
  return {
    path: m.path, args, ext: o.format, duration,
    tag: test ? 'проба' : o.format === 'png' ? 'кадры' : 'комбайн', frames: o.format === 'png'
  };
}

export function merge(files: Media[], o: Opts): Job {
  if (files.length < 2) throw new Error('Для склейки нужны хотя бы два файла');
  if ([...AUDIO, ...IMAGE].includes(o.format)) throw new Error('Для склейки выбери видеоформат');
  if (videoCodec(o) === 'copy' || ['copy', 'none'].includes(o.acodec))
    throw new Error('Для склейки выбери обычные видео- и аудиокодеки');
  const [w, h] = o.mergeSize.split('x');
  const fps = num(o.fps, 'Кадров/с', 0.01, 1000) ?? 30;
  const graph = files.map((f, i) => {
    if (!f.has_audio && !f.duration) throw new Error('У файла без звука неизвестна длительность');
    const audio = f.has_audio
      ? `[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo[a${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${f.duration}[a${i}]`;
    return `[${i}:v:0]scale=${w}:${h}:force_original_aspect_ratio=decrease,`
      + `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}];${audio}`;
  });
  graph.push(files.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${files.length}:v=1:a=1[vc][a]`);
  graph.push(`[vc]${videoCodec(o).endsWith('_vaapi') ? 'format=nv12,hwupload' : 'null'}[v]`);
  return {
    path: files[0].path, ext: o.format, tag: 'склейка', frames: false,
    duration: files.reduce((sum, f) => sum + f.duration, 0),
    args: [...hwIn(o), ...files.flatMap(f => ['-i', f.path]), '-filter_complex', graph.join(';'),
      '-map', '[v]', '-map', '[a]', ...videoArgs(o), ...audioArgs(o), ...fast(o), ...words(o.rawOut)]
  };
}