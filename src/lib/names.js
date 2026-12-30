export const AUDIO_EXT = ['mp3', 'm4a', 'm4b', 'mp4', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'webm', 'aif', 'aiff'];
const MIME = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
};
export const extOf = (name) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
export const mimeOf = (name) => MIME[extOf(name)] || 'audio/mpeg';
export const isAudio = (name) => !name.startsWith('._') && AUDIO_EXT.includes(extOf(name));
export const isCover = (name) => /^(cover|folder|front|album|portada)\.(jpe?g|png|webp)$/i.test(name);

// Deduce título, artista y álbum del nombre cuando el archivo no trae etiquetas.
export function guess(path) {
  const parts = path.split('/').filter(Boolean);
  let title = parts
    .pop()
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/_/g, ' ')
    .trim();
  let trackNo = 0;
  const n = title.match(/^(\d{1,3})(?:\s*[-.)]\s*|\s+)(?=\D)(.+)$/);
  if (n && Number(n[1]) < 200) {
    trackNo = Number(n[1]);
    title = n[2];
  }
  let artist = '';
  const m = title.match(/^(.+?)\s+[-–]\s+(.+)$/);
  if (m) [, artist, title] = m;
  const album = parts.length > 1 ? parts[parts.length - 1] : '';
  if (!artist && parts.length > 2) artist = parts[parts.length - 2];
  return { title, artist, album, trackNo };
}
