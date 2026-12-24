import type { Opts } from './tools';

export type Cfg = {
  quality: 'lossless' | 'visual' | 'max'; codec: string; preset: string;
  all_audio: boolean; subs: boolean; audio_kbps: number; target_mb: number | null;
};
export const DEF: Cfg = {
  quality: 'visual', codec: 'H.264', preset: 'slow',
  all_audio: false, subs: true, audio_kbps: 160, target_mb: null
};

export type Task = {
  id: string; group: string; name: string; note: string; verb: string;
  cfg?: Partial<Cfg>; tool?: Opts;
};
export const GROUPS: [string, string][] = [
  ['compress', 'Сжать'], ['social', 'Для соцсетей'], ['convert', 'Сменить формат'], ['improve', 'Улучшить']
];

const base: Partial<Cfg> = { quality: 'visual', codec: 'H.264', preset: 'slow', audio_kbps: 160, target_mb: null };

export const TASKS: Task[] = [
  { id: 'balance', group: 'compress', name: 'Почти без потерь', note: 'Подходит в большинстве случаев', verb: 'Сжать', cfg: base },
  { id: 'telegram', group: 'compress', name: 'До 50 МБ', note: 'Для мессенджеров, размер подберётся сам', verb: 'Сжать', cfg: { ...base, quality: 'max', audio_kbps: 128, target_mb: 50 } },
  { id: 'phone', group: 'compress', name: 'Для любых устройств', note: 'Телефон, телевизор, старый компьютер', verb: 'Сжать', cfg: { ...base, preset: 'medium' } },
  { id: 'tiny', group: 'compress', name: 'Самый маленький файл', note: 'Долго, старые устройства не откроют', verb: 'Сжать', cfg: { ...base, quality: 'max', codec: 'AV1' } },
  { id: 'archive', group: 'compress', name: 'Архив без потерь', note: 'Для хранения, файл может вырасти', verb: 'Сжать', cfg: { ...base, quality: 'lossless' } },
  { id: 'custom', group: 'compress', name: 'Свои настройки', note: 'Из раздела «Настройки»', verb: 'Сжать' },

  { id: 'light', group: 'social', name: 'Лёгкое видео 720p', note: 'Быстро отправить и посмотреть', verb: 'Подготовить', tool: { size: '720', crf: '26' } },
  { id: 'shorts', group: 'social', name: 'Shorts и Reels', note: 'Вертикально 9:16, края обрежутся', verb: 'Подготовить', tool: { aspect: '9/16', size: '1080', fps: '30' } },
  { id: 'square', group: 'social', name: 'Квадрат', note: '1:1 для ленты, края обрежутся', verb: 'Подготовить', tool: { aspect: '1/1', size: '1080' } },

  { id: 'mp4', group: 'convert', name: 'Быстро в MP4', note: 'Без потерь, но подходит не всем файлам', verb: 'Перевести в MP4', tool: { vcodec: 'copy', acodec: 'copy' } },
  { id: 'mp3', group: 'convert', name: 'Только звук', note: 'Сохранить дорожку в MP3', verb: 'Извлечь звук', tool: { format: 'mp3' } },
  { id: 'gif', group: 'convert', name: 'GIF', note: 'Первые 5 секунд видео', verb: 'Сделать GIF', tool: { format: 'gif', end: '5' } },
  { id: 'shot', group: 'convert', name: 'Скриншот', note: 'Кадр на 5-й секунде', verb: 'Сделать скриншот', tool: { format: 'jpg', start: '5' } },

  { id: 'voice', group: 'improve', name: 'Чистый голос', note: 'Меньше шума, ровная громкость', verb: 'Улучшить звук', tool: { vcodec: 'copy', aclean: true, loud: true } },
  { id: 'old', group: 'improve', name: 'Старая запись', note: 'Убрать полосы и шум, добавить резкость', verb: 'Улучшить', tool: { deint: true, denoise: 'hqdn3d', sharp: 'unsharp=5:5:0.6' } },
  { id: 'hdr', group: 'improve', name: 'Исправить блёклый HDR', note: 'Обычные цвета на любом экране', verb: 'Исправить цвета', tool: { hdr: true } },
  { id: 'fast', group: 'improve', name: 'Ускорить вдвое', note: 'Вместе со звуком', verb: 'Ускорить', tool: { speed: '2' } },
  { id: 'slow', group: 'improve', name: 'Плавно замедлить', note: 'Вдвое, обработка долгая', verb: 'Замедлить', tool: { speed: '0.5', smooth: true } },
  { id: 'strip', group: 'improve', name: 'Удалить метаданные', note: 'Дата, место и другие данные файла', verb: 'Удалить данные', tool: { vcodec: 'copy', acodec: 'copy', strip: true } }
];
